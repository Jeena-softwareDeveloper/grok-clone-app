import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRepos } from "../bots/bot-repository.js";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem, runAsSystem, runAsTenant } from "../database/row-security.js";
import { provisionMessagingIdentity } from "../messaging/messaging.js";
import { extendByokFreePeriod } from "./billing.js";
import { activatePrepaidPlanPeriod } from "./hosted-plan-payment.js";
import { creditAccount } from "./model-credits.js";
import { organizationPlan } from "./organization-plan.js";
import { unlockPlanTokens } from "./plan-token-unlock.js";
import { organizationComputerSizes } from "./sandbox-allowance.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;
const DAY_MS = 86_400_000;

dbTests("organizationPlan", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let settings: { saasMode: string } | null = null;
  let organizationId: string;
  const createdPlans: string[] = [];
  const now = new Date();

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    prisma = asSystem(db.prisma);
    settings = await prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { saasMode: true },
    });
    await prisma.deploymentSettings.upsert({
      where: { id: "default" },
      create: { id: "default", saasMode: "hosted_only" },
      update: { saasMode: "hosted_only" },
    });
    for (const [id, tokens] of [
      ["base", 0n],
      ["pro", 20_000n],
      ["max", 60_000n],
    ] as const) {
      if (await prisma.saasPlan.findUnique({ where: { id } })) continue;
      await prisma.saasPlan.create({
        data: {
          id,
          name: id,
          kind: "subscription",
          monthlyPriceMinor: 49_900,
          annualPriceMinor: 499_000,
          includedPlatformTokens: tokens,
          computerSize: id === "max" ? "large" : "standard",
        },
      });
      createdPlans.push(id);
    }
  });

  beforeEach(async () => {
    organizationId = `op-${crypto.randomUUID()}`;
    await prisma.organization.create({
      data: { id: organizationId, name: "Plan fixture", slug: organizationId, createdAt: now },
    });
    await creditAccount(prisma, organizationId);
    await prisma.modelCreditAccount.update({
      where: { organizationId },
      data: { mode: "credits" },
    });
  });

  afterEach(async () => {
    await prisma.billingPaymentRecord.deleteMany({ where: { organizationId } });
    await prisma.organization.delete({ where: { id: organizationId } });
  });

  afterAll(async () => {
    await prisma.saasPlan.deleteMany({ where: { id: { in: createdPlans } } });
    if (settings)
      await prisma.deploymentSettings.update({ where: { id: "default" }, data: settings });
    else await prisma.deploymentSettings.delete({ where: { id: "default" } });
    await prisma.$disconnect();
    await db.pool.end();
  });

  const subscribe = (id: string, byokTier: string) =>
    prisma.billingAccount.create({
      data: {
        organizationId: id,
        customerId: `${id}-customer`,
        subscriptionId: `${id}-sub`,
        status: "active",
        byokTier,
        byokInterval: "month",
        currentPeriodStartsAt: now,
        currentPeriodEndsAt: new Date(now.getTime() + 30 * DAY_MS),
      },
    });

  const pay = (
    id: string,
    data: { planId: string | null; kind?: string; createdAt?: Date; interval?: string },
  ) =>
    prisma.billingPaymentRecord.create({
      data: {
        provider: "test",
        providerPaymentId: `${id}-pay`,
        organizationId: id,
        customerId: `${id}-customer`,
        planId: data.planId,
        kind: data.kind ?? "credit_pack",
        amountMinor: 12_345,
        status: "captured",
        createdAt: data.createdAt ?? now,
        metadata: data.interval ? { interval: data.interval } : {},
      },
    });

  const grant = (tier: "pro" | "max") =>
    prisma.$transaction((tx) => extendByokFreePeriod(tx, organizationId, 30, tier));

  it("keeps a live card subscription on the current tier after a plan change", async () => {
    await subscribe(organizationId, "max");
    await pay(organizationId, { planId: "pro", kind: "subscription" });
    expect(await organizationPlan(prisma, organizationId, now)).toMatchObject({
      status: "paid",
      planId: "max",
      tier: "max",
      source: "subscription",
    });
  });

  it("reads a card subscription whose payment has no planId", async () => {
    await subscribe(organizationId, "pro");
    await pay(organizationId, { planId: null, kind: "subscription" });
    expect(await organizationPlan(prisma, organizationId, now)).toMatchObject({
      status: "paid",
      planId: "pro",
      tier: "pro",
      source: "subscription",
    });
    expect(await unlockPlanTokens(prisma, organizationId, now)).not.toBeNull();
  });

  it("runs a prepaid UPI payment for its recorded interval and ends it after", async () => {
    await prisma.billingAccount.create({
      data: { organizationId, customerId: `${organizationId}-customer` },
    });
    await pay(organizationId, { planId: "max", interval: "year" });
    await activatePrepaidPlanPeriod(prisma, organizationId, now);
    const later = new Date(now.getTime() + 100 * DAY_MS);
    expect(await organizationPlan(prisma, organizationId, later)).toMatchObject({
      status: "paid",
      planId: "max",
      source: "prepaid",
    });
    const expired = new Date(now.getTime() + 366 * DAY_MS);
    expect(await organizationPlan(prisma, organizationId, expired)).toMatchObject({
      status: "free",
      planId: null,
    });
  });

  it("ends a prepaid plan after its paid period even if a subscription id remains", async () => {
    await prisma.billingAccount.create({
      data: {
        organizationId,
        customerId: `${organizationId}-customer`,
        subscriptionId: `${organizationId}-leftover`,
        status: "active",
        currentPeriodStartsAt: now,
        currentPeriodEndsAt: new Date(now.getTime() + 31 * DAY_MS),
      },
    });
    await pay(organizationId, { planId: "pro" });
    await activatePrepaidPlanPeriod(prisma, organizationId, now);
    expect(await organizationPlan(prisma, organizationId, now)).toMatchObject({
      status: "paid",
      planId: "pro",
      source: "prepaid",
    });
    const expired = new Date(now.getTime() + 32 * DAY_MS);
    expect(await organizationPlan(prisma, organizationId, expired)).toMatchObject({
      status: "free",
      planId: null,
    });
  });

  it("ends a fully refunded prepaid plan", async () => {
    await prisma.billingAccount.create({
      data: { organizationId, customerId: `${organizationId}-customer` },
    });
    const payment = await pay(organizationId, { planId: "pro" });
    await activatePrepaidPlanPeriod(prisma, organizationId, now);
    await prisma.billingPaymentRecord.update({
      where: { id: payment.id },
      data: { status: "refunded", refundedMinor: payment.amountMinor },
    });
    expect(await organizationPlan(prisma, organizationId, now)).toMatchObject({
      status: "free",
      planId: null,
      tier: null,
    });
  });

  it("gives an admin grant alone a complimentary plan with its tokens", async () => {
    await grant("max");
    const at = new Date();
    expect(await organizationPlan(prisma, organizationId, at)).toMatchObject({
      status: "complimentary",
      planId: "max",
      source: "grant",
      paid: null,
    });
    expect(await unlockPlanTokens(prisma, organizationId, at)).not.toBeNull();
    const max = await prisma.saasPlan.findUniqueOrThrow({ where: { id: "max" } });
    const sizes = await organizationComputerSizes(prisma, [organizationId], at);
    expect(sizes.get(organizationId)?.at(-1)).toBe(max.computerSize);
    expect(
      await organizationPlan(prisma, organizationId, new Date(at.getTime() + 31 * DAY_MS)),
    ).toMatchObject({ status: "free", planId: null });
  });

  it("raises a paid plan to a higher grant and keeps a higher paid plan", async () => {
    await subscribe(organizationId, "standard");
    await grant("pro");
    expect(await organizationPlan(prisma, organizationId)).toMatchObject({
      status: "paid",
      planId: "pro",
      source: "grant",
      paid: { planId: "base" },
    });
    await prisma.billingAccount.update({ where: { organizationId }, data: { byokTier: "max" } });
    expect(await organizationPlan(prisma, organizationId)).toMatchObject({
      planId: "max",
      source: "subscription",
    });
  });

  it("removes the plan while the organization is suspended", async () => {
    await subscribe(organizationId, "pro");
    await prisma.organization.update({
      where: { id: organizationId },
      data: { suspendedAt: now },
    });
    expect(await organizationPlan(prisma, organizationId, now)).toMatchObject({
      status: "suspended",
      planId: null,
      tier: null,
    });
  });

  it("lets a Pro subscription without a tagged payment add a second bot", async () => {
    const address = `+1555${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`;
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "sendblue", address }),
    );
    const actor = {
      userId: identity.userId,
      spaceId: identity.spaceId,
      email: "plan@example.com",
      isDeploymentOwner: false,
    };
    const space = await prisma.space.findUniqueOrThrow({ where: { id: actor.spaceId } });
    const create = (name: string) =>
      runAsTenant(actor, () =>
        createRepos(db.prisma).createBot(actor, {
          name,
          description: "",
          instructions: "",
          notifyOnFinish: true,
        }),
      );
    try {
      await prisma.bot.updateMany({
        where: { spaceId: actor.spaceId },
        data: { archivedAt: now },
      });
      await create("Ada");
      await expect(create("Ben")).rejects.toMatchObject({ code: "FORBIDDEN" });
      await subscribe(space.organizationId, "pro");
      await pay(space.organizationId, { planId: null, kind: "subscription" });
      await expect(create("Ben")).resolves.toMatchObject({ name: "Ben" });
    } finally {
      await prisma.billingPaymentRecord.deleteMany({
        where: { organizationId: space.organizationId },
      });
      await prisma.messagingIdentity.deleteMany({ where: { provider: "sendblue", address } });
      await prisma.organization.deleteMany({ where: { id: space.organizationId } });
      await prisma.user.deleteMany({ where: { id: actor.userId } });
    }
  });
});
