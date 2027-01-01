import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem } from "../database/row-security.js";
import { creditAccount, settleModelCredits } from "./model-credits.js";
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
  let initialRate: {
    platformFeePercent: number;
    searchMultiplier: number;
  } | null = null;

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
    initialRate = await prisma.platformTokenRate.findUnique({
      where: { id: "initial" },
      select: { platformFeePercent: true, searchMultiplier: true },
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
    await prisma.space.create({
      data: { id: `${organizationId}-space`, organizationId, name: "General" },
    });
    await prisma.user.create({
      data: {
        id: `${organizationId}-user`,
        name: "Usage",
        email: `${organizationId}@example.test`,
      },
    });
  });

  afterEach(async () => {
    await prisma.usageRecord.deleteMany({ where: { spaceId: `${organizationId}-space` } });
    await prisma.computerRun.deleteMany({ where: { spaceId: `${organizationId}-space` } });
    await prisma.billingPaymentRecord.deleteMany({ where: { organizationId } });
    await prisma.organization.delete({ where: { id: organizationId } });
    await prisma.user.deleteMany({ where: { id: `${organizationId}-user` } });
    await prisma.saasPlan.deleteMany({ where: { id: `${organizationId}-pro` } });
    if (initialRate)
      await prisma.platformTokenRate.update({
        where: { id: "initial" },
        data: initialRate,
      });
    else await prisma.platformTokenRate.deleteMany({ where: { id: "initial" } });
  });

  afterAll(async () => {
    if (initialRate)
      await prisma.platformTokenRate.update({
        where: { id: "initial" },
        data: initialRate,
      });
    else await prisma.platformTokenRate.deleteMany({ where: { id: "initial" } });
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
    expect(afterWeek1.balanceMicros).toBeGreaterThanOrEqual(0n);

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

  it("charges each week of a computer run against that week's tokens", async () => {
    await unlockPlanTokens(prisma, organizationId, periodStart);
    const runStart = new Date(week2.getTime() - 3_600_000);
    const runEnd = new Date(week2.getTime() + 3_600_000);
    await prisma.computerRun.create({
      data: {
        computerId: `${organizationId}-computer`,
        spaceId: `${organizationId}-space`,
        kind: "e2b",
        size: "standard",
        startedAt: runStart,
        endedAt: runEnd,
      },
    });
    await settleHostedPlatformUsage(prisma, organizationId, runEnd);
    await unlockPlanTokens(prisma, organizationId, week2);
    await settleHostedPlatformUsage(prisma, organizationId, runEnd);
    const charges = await prisma.modelCreditEntry.findMany({
      where: { organizationId, source: { startsWith: "usage:computer:" } },
      orderBy: { createdAt: "asc" },
    });
    expect(charges).toHaveLength(2);
    expect(charges[0]?.createdAt.getTime()).toBe(runStart.getTime());
    expect(charges[1]?.createdAt.getTime()).toBe(week2.getTime());
    const weekLots = await prisma.modelCreditLot.findMany({
      where: { organizationId, expiresAt: { not: null } },
      orderBy: { createdAt: "asc" },
    });
    expect(weekLots.length).toBeGreaterThanOrEqual(2);
    expect(weekLots[0]?.usedMicros).toBeGreaterThan(0n);
    expect(weekLots[1]?.usedMicros).toBeGreaterThan(0n);
  });

  it("does not charge an account below zero", async () => {
    await unlockPlanTokens(prisma, organizationId, periodStart);
    const before = await prisma.modelCreditAccount.findUniqueOrThrow({
      where: { organizationId },
    });
    expect(before.balanceMicros).toBeGreaterThan(0n);
    await prisma.mediaCharge.create({
      data: {
        organizationId,
        source: `media:${organizationId}-over`,
        kind: "image",
        amountMicros: 2_000_000_000,
        createdAt: periodStart,
      },
    });
    await settleHostedPlatformUsage(prisma, organizationId, periodStart);
    const after = await prisma.modelCreditAccount.findUniqueOrThrow({
      where: { organizationId },
    });
    expect(after.balanceMicros).toBe(0n);
  });

  it("does not keep a platform fee after a reserved call settles to zero", async () => {
    await prisma.platformTokenRate.upsert({
      where: { id: "initial" },
      create: { id: "initial", effectiveFrom: new Date(0), platformFeePercent: 10 },
      update: { platformFeePercent: 10 },
    });
    await unlockPlanTokens(prisma, organizationId, periodStart);
    const callId = `${organizationId}-call`;
    await prisma.modelCreditEntry.create({
      data: {
        id: callId,
        callId,
        source: `call:${callId}`,
        organizationId,
        amountMicros: -1_000_000n,
        pending: true,
      },
    });
    await prisma.modelCreditAccount.update({
      where: { organizationId },
      data: { balanceMicros: { decrement: 1_000_000n } },
    });
    await settleHostedPlatformUsage(prisma, organizationId, periodStart);
    expect(
      await prisma.modelCreditEntry.findUnique({ where: { source: `usage:llm-fee:${callId}` } }),
    ).toBeNull();
    await prisma.modelCreditEntry.create({
      data: {
        source: `usage:llm-fee:${callId}`,
        organizationId,
        amountMicros: -100_000n,
        createdAt: periodStart,
      },
    });
    await prisma.modelCreditAccount.update({
      where: { organizationId },
      data: { balanceMicros: { decrement: 100_000n } },
    });
    await settleModelCredits(prisma, callId, 0, periodStart);
    await settleHostedPlatformUsage(prisma, organizationId, periodStart);
    const fee = await prisma.modelCreditEntry.findUnique({
      where: { source: `usage:llm-fee:${callId}` },
    });
    expect(fee?.amountMicros ?? 0n).toBe(0n);
  });

  it("credits a search tariff that is cheaper than the recorded model cost", async () => {
    await prisma.platformTokenRate.upsert({
      where: { id: "initial" },
      create: { id: "initial", effectiveFrom: new Date(0), searchMultiplier: 0.5 },
      update: { searchMultiplier: 0.5 },
    });
    await unlockPlanTokens(prisma, organizationId, periodStart);
    const callId = `${organizationId}-search`;
    await prisma.modelCreditEntry.create({
      data: {
        id: callId,
        callId,
        source: `call:${callId}`,
        organizationId,
        amountMicros: -100_000n,
        pending: false,
        createdAt: periodStart,
      },
    });
    await prisma.modelCreditAccount.update({
      where: { organizationId },
      data: { balanceMicros: { decrement: 100_000n } },
    });
    await prisma.usageRecord.create({
      data: {
        spaceId: `${organizationId}-space`,
        userId: `${organizationId}-user`,
        provider: "test",
        model: "search",
        callId,
        operationKind: "search",
        costUsd: 0.1,
        createdAt: periodStart,
      },
    });
    const before = await prisma.modelCreditAccount.findUniqueOrThrow({
      where: { organizationId },
    });
    await settleHostedPlatformUsage(prisma, organizationId, periodStart);
    const fee = await prisma.modelCreditEntry.findUniqueOrThrow({
      where: { source: `usage:llm-fee:${callId}` },
    });
    expect(fee.amountMicros).toBe(50_000n);
    const after = await prisma.modelCreditAccount.findUniqueOrThrow({
      where: { organizationId },
    });
    expect(after.balanceMicros).toBe(before.balanceMicros + 50_000n);
  });
});
