import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem } from "../database/row-security.js";
import { creditAccount } from "./model-credits.js";
import { unlockPlanTokens } from "./plan-token-unlock.js";
import { hostedPlatformTokenUsage } from "./platform-tokens.js";
import { settleHostedPlatformUsage } from "./settle-platform-usage.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

dbTests("hosted platform usage settlement", () => {
  let organizationId: string;
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let settings: { saasMode: string } | null = null;
  const periodStart = new Date();
  periodStart.setUTCMinutes(0, 0, 0);
  const monthEnd = new Date(periodStart.getTime() + 31 * 86_400_000);
  const week2 = new Date(periodStart.getTime() + 7 * 86_400_000);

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
  });

  beforeEach(async () => {
    organizationId = `su-${crypto.randomUUID()}`;
    await prisma.organization.create({
      data: {
        id: organizationId,
        name: "Usage settlement fixture",
        slug: organizationId,
        createdAt: new Date(),
      },
    });
    await creditAccount(prisma, organizationId);
    await prisma.modelCreditAccount.update({
      where: { organizationId },
      data: { mode: "credits" },
    });
    await prisma.billingAccount.create({
      data: {
        organizationId,
        customerId: `${organizationId}-customer`,
        status: "active",
        byokTier: "pro",
        byokInterval: "month",
        currentPeriodStartsAt: periodStart,
        currentPeriodEndsAt: monthEnd,
      },
    });
    await prisma.saasPlan.create({
      data: {
        id: `${organizationId}-pro`,
        name: "Pro",
        kind: "subscription",
        monthlyPriceMinor: 49_900,
        annualPriceMinor: 499_000,
        includedPlatformTokens: 20_000n,
      },
    });
    await prisma.billingPaymentRecord.create({
      data: {
        provider: "test",
        providerPaymentId: `${organizationId}-pay`,
        organizationId,
        customerId: `${organizationId}-customer`,
        planId: `${organizationId}-pro`,
        kind: "subscription",
        amountMinor: 49_900,
        status: "captured",
        createdAt: periodStart,
      },
    });
  });

  afterEach(async () => {
    await prisma.billingPaymentRecord.deleteMany({ where: { organizationId } });
    await prisma.organization.delete({ where: { id: organizationId } });
    await prisma.saasPlan.deleteMany({ where: { id: `${organizationId}-pro` } });
  });

  afterAll(async () => {
    if (settings)
      await prisma.deploymentSettings.update({ where: { id: "default" }, data: settings });
    else await prisma.deploymentSettings.deleteMany({ where: { id: "default" } });
    await prisma.$disconnect();
    await db.pool.end();
  });

  it("charges media against the week that was active then, not the next week's tokens", async () => {
    await unlockPlanTokens(prisma, organizationId, periodStart);
    const before = await prisma.modelCreditAccount.findUniqueOrThrow({
      where: { organizationId },
    });
    await prisma.mediaCharge.create({
      data: {
        organizationId,
        source: `media:${organizationId}`,
        kind: "image",
        amountMicros: 50_000,
        createdAt: periodStart,
      },
    });
    await settleHostedPlatformUsage(prisma, organizationId, periodStart);
    const settled = await prisma.modelCreditEntry.findFirst({
      where: { organizationId, source: { startsWith: "usage:media:" } },
    });
    expect(settled).not.toBeNull();
    const afterWeek1 = await prisma.modelCreditAccount.findUniqueOrThrow({
      where: { organizationId },
    });
    expect(afterWeek1.balanceMicros).toBeLessThan(before.balanceMicros);

    await unlockPlanTokens(prisma, organizationId, week2);
    await settleHostedPlatformUsage(prisma, organizationId, week2);
    const week2Balance = await hostedPlatformTokenUsage(prisma, organizationId, week2);
    const week2Account = await prisma.modelCreditAccount.findUniqueOrThrow({
      where: { organizationId },
    });
    expect(week2Account.balanceMicros).toBeGreaterThan(0n);
    expect(week2Balance.remainingMicros).toBe(Number(week2Account.balanceMicros));
    const mediaAgain = await prisma.modelCreditEntry.findMany({
      where: { organizationId, source: { startsWith: "usage:media:" } },
    });
    expect(mediaAgain).toHaveLength(1);
  });
});
