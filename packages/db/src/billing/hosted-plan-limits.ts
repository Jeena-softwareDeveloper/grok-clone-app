import { isOrgEligiblePlanTier } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "../database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "../database/row-security.js";
import { isOwnerRole, LIVE_ORGANIZATION, organizationForMember } from "./billing.js";
import { organizationPlan, organizationPlans } from "./organization-plan.js";
import { isHostedSaas } from "./platform-tokens.js";

class HostedPlanLimitError extends ClientError {
  constructor(message: string) {
    super("FORBIDDEN", message);
    this.name = "HostedPlanLimitError";
  }
}

type LimitActor = { spaceId: string; userId: string };

/** Pro and above can add organizations, extra bots, and extra chats. */
export function hostedPlanAllowsTeam(planId: string | null | undefined): boolean {
  return isOrgEligiblePlanTier(planId);
}

/** Deployment admins are not held to plan limits. */
async function exemptAdmin(prisma: PrismaClient, userId: string): Promise<boolean> {
  const admins = (process.env.JEENORA_ADMIN_EMAILS ?? "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (admins.length === 0) return false;
  const user = await runAsSystem("check the admin plan exemption", () =>
    prisma.user.findUnique({ where: { id: userId }, select: { email: true, emailVerified: true } }),
  );
  return Boolean(user?.emailVerified && admins.includes(user.email.toLowerCase()));
}

/** The organization billing charges for this person's work in the Space. */
async function billedOrganization(prisma: PrismaClient, actor: LimitActor): Promise<string | null> {
  return runAsSystem("find the organization a plan limit applies to", async () => {
    const member = await organizationForMember(prisma, actor);
    if (member) return member.organizationId;
    const space = await prisma.space.findUnique({
      where: { id: actor.spaceId },
      select: { organizationId: true },
    });
    return space?.organizationId ?? null;
  });
}

/** The organization whose plan holds this person to Base, or null when nothing limits them. */
async function baseOrganization(prisma: PrismaClient, actor: LimitActor): Promise<string | null> {
  if (!(await isHostedSaas(prisma))) return null;
  const organizationId = await billedOrganization(prisma, actor);
  if (!organizationId) return null;
  if (hostedPlanAllowsTeam((await organizationPlan(prisma, organizationId)).tier)) return null;
  return (await exemptAdmin(prisma, actor.userId)) ? null : organizationId;
}

/**
 * Same limit, read on the open transaction. A second pool checkout here deadlocks once every
 * connection is already inside a bot-creation transaction.
 */
async function baseOrganizationInTransaction(
  db: Prisma.TransactionClient,
  actor: LimitActor,
): Promise<string | null> {
  if (typeof db.deploymentSettings?.findUnique !== "function") return null;
  const hosted = await runAsSystemInTransaction(db, "read SaaS mode for a bot limit", () =>
    db.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { saasMode: true },
    }),
  );
  if (hosted?.saasMode !== "hosted_only") return null;
  const organizationId = await runAsSystemInTransaction(
    db,
    "find the organization a plan limit applies to",
    async () => {
      const member = await organizationForMember(db as unknown as PrismaClient, actor);
      if (member) return member.organizationId;
      const space = await db.space.findUnique({
        where: { id: actor.spaceId },
        select: { organizationId: true },
      });
      return space?.organizationId ?? null;
    },
  );
  if (!organizationId) return null;
  const plan = await runAsSystemInTransaction(
    db,
    "read the organization plan for a bot limit",
    () => organizationPlan(db as unknown as PrismaClient, organizationId),
  );
  if (hostedPlanAllowsTeam(plan.tier)) return null;
  const admins = (process.env.JEENORA_ADMIN_EMAILS ?? "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (admins.length === 0) return organizationId;
  const user = await runAsSystemInTransaction(db, "check the admin plan exemption", () =>
    db.user.findUnique({
      where: { id: actor.userId },
      select: { email: true, emailVerified: true },
    }),
  );
  return user?.emailVerified && admins.includes(user.email.toLowerCase()) ? null : organizationId;
}

/** Active bots across every Space of the organization. */
export function organizationBotCount(
  db: Pick<PrismaClient, "bot">,
  organizationId: string,
): Promise<number> {
  return db.bot.count({ where: { archivedAt: null, space: { organizationId } } });
}

export async function assertHostedPlanAllowsBot(
  db: Prisma.TransactionClient,
  _prisma: PrismaClient,
  actor: LimitActor,
): Promise<void> {
  const organizationId = await baseOrganizationInTransaction(db, actor);
  if (!organizationId) return;
  const bots = await runAsSystemInTransaction(db, "count the organization's bots", () =>
    organizationBotCount(db, organizationId),
  );
  if (bots >= 1) {
    throw new HostedPlanLimitError("Base includes one bot. Upgrade to Pro to add more.");
  }
}

export async function assertHostedPlanAllowsChat(
  prisma: PrismaClient,
  actor: LimitActor,
): Promise<void> {
  if (!(await baseOrganization(prisma, actor))) return;
  throw new HostedPlanLimitError("Base includes one chat. Upgrade to Pro to add more.");
}

/** Whether one of the organizations this person owns is on a plan that allows more of them. */
export async function hostedPlanAllowsOrganization(
  prisma: PrismaClient,
  userId: string,
): Promise<boolean> {
  const memberships = await runAsSystem("read owned organizations for plan limits", () =>
    prisma.member.findMany({
      where: { userId, role: { contains: "owner" }, organization: LIVE_ORGANIZATION },
      select: { organizationId: true, role: true },
    }),
  );
  const owned = memberships.filter((row) => isOwnerRole(row.role)).map((row) => row.organizationId);
  const plans = await organizationPlans(prisma, owned);
  return [...plans.values()].some((plan) => hostedPlanAllowsTeam(plan.tier));
}

export async function assertHostedPlanAllowsOrganization(
  prisma: PrismaClient,
  userId: string,
): Promise<void> {
  if (!(await isHostedSaas(prisma))) return;
  if (await hostedPlanAllowsOrganization(prisma, userId)) return;
  if (await exemptAdmin(prisma, userId)) return;
  throw new HostedPlanLimitError("Organizations start on Pro.");
}
