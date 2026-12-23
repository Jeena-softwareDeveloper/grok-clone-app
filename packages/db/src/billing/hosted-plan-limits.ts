import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "../database/client.js";
import { latestHostedPlanPayment } from "./hosted-plan-payment.js";
import { isHostedSaas } from "./platform-tokens.js";

const OWNER = { contains: "owner" };
const TEAM_PLANS = new Set(["pro", "max", "ultra"]);

class HostedPlanLimitError extends ClientError {
  constructor(message: string) {
    super("FORBIDDEN", message);
    this.name = "HostedPlanLimitError";
  }
}

/** Pro and above can add organizations, extra bots, and extra chats. */
export function hostedPlanAllowsTeam(planId: string | null | undefined): boolean {
  return Boolean(planId && TEAM_PLANS.has(planId));
}

async function hostedPlanIdForOrganization(
  prisma: PrismaClient,
  organizationId: string,
): Promise<string | null> {
  const latest = await latestHostedPlanPayment(prisma, organizationId);
  return latest?.period.plan.id ?? null;
}

async function organizationIdForSpace(
  db: Prisma.TransactionClient | PrismaClient,
  spaceId: string,
): Promise<string | null> {
  const space = await db.space.findUnique({
    where: { id: spaceId },
    select: { organizationId: true },
  });
  return space?.organizationId ?? null;
}

export async function assertHostedPlanAllowsBot(
  db: Prisma.TransactionClient | PrismaClient,
  prisma: PrismaClient,
  spaceId: string,
): Promise<void> {
  if (!(await isHostedSaas(prisma))) return;
  const organizationId = await organizationIdForSpace(db, spaceId);
  if (!organizationId) return;
  if (hostedPlanAllowsTeam(await hostedPlanIdForOrganization(prisma, organizationId))) return;
  const bots = await db.bot.count({
    where: { archivedAt: null, space: { organizationId } },
  });
  if (bots >= 1) {
    throw new HostedPlanLimitError("Base includes one bot. Upgrade to Pro to add more.");
  }
}

export async function assertHostedPlanAllowsChat(
  db: Prisma.TransactionClient | PrismaClient,
  prisma: PrismaClient,
  spaceId: string,
): Promise<void> {
  if (!(await isHostedSaas(prisma))) return;
  const organizationId = await organizationIdForSpace(db, spaceId);
  if (!organizationId) return;
  if (hostedPlanAllowsTeam(await hostedPlanIdForOrganization(prisma, organizationId))) return;
  throw new HostedPlanLimitError("Base includes one chat. Upgrade to Pro to add more.");
}

export async function assertHostedPlanAllowsOrganization(
  prisma: PrismaClient,
  userId: string,
): Promise<void> {
  if (!(await isHostedSaas(prisma))) return;
  const owned = await prisma.member.findMany({
    where: { userId, role: OWNER },
    select: { organizationId: true },
  });
  for (const row of owned) {
    if (hostedPlanAllowsTeam(await hostedPlanIdForOrganization(prisma, row.organizationId))) {
      return;
    }
  }
  throw new HostedPlanLimitError("Organizations start on Pro.");
}
