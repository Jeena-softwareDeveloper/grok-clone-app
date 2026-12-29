import { WEEK_TOKENS_EXHAUSTED_ERROR } from "@rakazo/core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem } from "../database/row-security.js";
import { creditAccount, reconcileCreditPurchase, reserveModelCredits } from "./model-credits.js";
import { planTokenBalance, unlockPlanTokens } from "./plan-token-unlock.js";
import { currentPlatformTokenRates } from "./platform-tokens.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

dbTests("plan token unlock", () => {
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
    organizationId = `pt-${crypto.randomUUID()}`;
    await prisma.organization.create({
      data: {
        id: organizationId,
        name: "Plan token fixture",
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

  const weekLot = async (now: Date) => {
    const window = await unlockPlanTokens(prisma, organizationId, now);
    const entry = await prisma.modelCreditEntry.findUnique({
      where: { source: `purchase:${window?.weekPurchaseId}` },
    });
    const lot = entry ? await prisma.modelCreditLot.findUnique({ where: { id: entry.id } }) : null;
    return { window, lot };
  };

  it("unlocks one week of plan tokens and expires the unused week", async () => {
    const first = await weekLot(periodStart);
    const rate = await currentPlatformTokenRates(prisma, periodStart);
    expect(first.window?.weekTokens).toBe(5_000);
    expect(first.lot?.expiresAt?.toISOString()).toBe(week2.toISOString());
    expect(Number(first.lot?.amountMicros)).toBe(5_000 * rate.microsPerToken);
    const fresh = await planTokenBalance(prisma, organizationId, 5_000, periodStart);
    expect(fresh.weekUsedPercent).toBe(0);
    expect(fresh.monthUsedPercent).toBe(0);
    expect(fresh.monthResetsAt).toBe(monthEnd.toISOString());

    const second = await weekLot(week2);
    const expired = await prisma.modelCreditLot.findUnique({ where: { id: first.lot!.id } });
    expect(expired?.availableMicros).toBe(0n);
    expect(Number(expired?.expiredMicros)).toBe(5_000 * rate.microsPerToken);
    expect(second.window?.weekTokens).toBe(5_000);
    expect(second.lot?.id).not.toBe(first.lot?.id);
    expect(Number(second.lot?.availableMicros)).toBe(5_000 * rate.microsPerToken);
  });

  it("unlocks weekly and monthly percent from a credit_pack payment with a Pro planId", async () => {
    await prisma.billingAccount.update({
      where: { organizationId },
      data: {
        status: null,
        currentPeriodStartsAt: null,
        currentPeriodEndsAt: null,
      },
    });
    await prisma.billingPaymentRecord.update({
      where: { providerPaymentId: `${organizationId}-pay` },
      data: { kind: "credit_pack" },
    });
    const unlocked = await weekLot(periodStart);
    expect(unlocked.window?.weekTokens).toBe(5_000);
    const balance = await planTokenBalance(prisma, organizationId, 5_000, periodStart);
    expect(balance.weekUsedPercent).toBe(0);
    expect(balance.monthUsedPercent).toBe(0);
    const account = await prisma.billingAccount.findUniqueOrThrow({ where: { organizationId } });
    expect(account.status).toBe("active");
  });

  it("does not make a yearly payment spendable for twelve months at once", async () => {
    await prisma.billingAccount.update({
      where: { organizationId },
      data: {
        byokInterval: "year",
        currentPeriodEndsAt: new Date(periodStart.getTime() + 365 * 86_400_000),
      },
    });
    await reconcileCreditPurchase(
      prisma,
      organizationId,
      {
        id: `saas-payment:${organizationId}-year`,
        amountCents: 24_000,
      },
      periodStart,
    );
    const unlocked = await weekLot(periodStart);
    const rate = await currentPlatformTokenRates(prisma, periodStart);
    const lasting = await prisma.modelCreditLot.aggregate({
      where: { organizationId, expiresAt: null, availableMicros: { gt: 0n } },
      _sum: { availableMicros: true },
    });
    expect(lasting._sum.availableMicros ?? 0n).toBe(0n);
    expect(Number(unlocked.lot?.availableMicros)).toBe(5_000 * rate.microsPerToken);
    const account = await prisma.modelCreditAccount.findUniqueOrThrow({
      where: { organizationId },
    });
    expect(Number(account.balanceMicros)).toBe(5_000 * rate.microsPerToken);
  });

  it("raises a paid plan's limits to a running admin grant of a bigger plan", async () => {
    const existing = await prisma.saasPlan.findUnique({ where: { id: "ultra" } });
    const ultra =
      existing ??
      (await prisma.saasPlan.create({
        data: {
          id: "ultra",
          name: "Ultra",
          kind: "subscription",
          monthlyPriceMinor: 199_900,
          includedPlatformTokens: 80_000n,
        },
      }));
    try {
      await prisma.freeByokTier.create({
        data: { organizationId, tier: "ultra", expiresAt: monthEnd },
      });
      const { window, lot } = await weekLot(periodStart);
      expect(window?.monthlyLimitTokens).toBe(Number(ultra.includedPlatformTokens));
      expect(window?.weekTokens).toBe(5_000);
      const rate = await currentPlatformTokenRates(prisma, periodStart);
      expect(Number(lot?.amountMicros)).toBe(5_000 * rate.microsPerToken);
      const extra = await prisma.modelCreditEntry.findUnique({
        where: { source: `purchase:${window?.upgrade?.purchaseId}` },
      });
      expect(window!.upgrade!.tokens).toBeGreaterThan(0);
      // Lots are stored in whole cents.
      expect(
        Math.abs(Number(extra?.amountMicros) - window!.upgrade!.tokens * rate.microsPerToken),
      ).toBeLessThanOrEqual(10_000);
    } finally {
      if (!existing) await prisma.saasPlan.delete({ where: { id: "ultra" } });
    }
  });

  it("keeps hosted top-up lots spendable and restores ones expired as plan grants", async () => {
    const rate = await currentPlatformTokenRates(prisma, periodStart);
    await prisma.billingPaymentRecord.create({
      data: {
        provider: "test",
        providerPaymentId: `${organizationId}-topup-pay`,
        organizationId,
        customerId: `${organizationId}-customer`,
        planId: null,
        kind: "credit_pack",
        amountMinor: 29_900,
        status: "captured",
        createdAt: periodStart,
      },
    });
    await reconcileCreditPurchase(
      prisma,
      organizationId,
      {
        id: `saas-payment:${organizationId}-topup-pay`,
        amountCents: 100,
      },
      periodStart,
    );
    await unlockPlanTokens(prisma, organizationId, periodStart);
    const topUp = await prisma.modelCreditEntry.findUniqueOrThrow({
      where: { source: `purchase:saas-payment:${organizationId}-topup-pay` },
    });
    const live = await prisma.modelCreditLot.findUniqueOrThrow({ where: { id: topUp.id } });
    expect(live.expiresAt).toBeNull();
    expect(live.availableMicros).toBeGreaterThan(0n);

    await prisma.$transaction(async (tx) => {
      await tx.modelCreditLot.update({
        where: { id: live.id },
        data: {
          availableMicros: 0n,
          expiredMicros: live.availableMicros,
          expiresAt: periodStart,
        },
      });
      await tx.modelCreditEntry.create({
        data: {
          source: `expiry:${live.id}`,
          organizationId,
          amountMicros: -live.availableMicros,
        },
      });
      await tx.modelCreditAccount.update({
        where: { organizationId },
        data: { balanceMicros: { decrement: live.availableMicros } },
      });
    });
    await unlockPlanTokens(prisma, organizationId, periodStart);
    const restored = await prisma.modelCreditLot.findUniqueOrThrow({ where: { id: live.id } });
    expect(restored.expiresAt).toBeNull();
    expect(restored.availableMicros).toBe(live.availableMicros);
    expect(Number(restored.availableMicros)).toBe(100 * 10_000);
    expect(rate.microsPerToken).toBeGreaterThan(0);
  });

  it("keeps top-up tokens spendable after the week is gone and refuses a run", async () => {
    const rate = await currentPlatformTokenRates(prisma, periodStart);
    await unlockPlanTokens(prisma, organizationId, periodStart);
    await reconcileCreditPurchase(
      prisma,
      organizationId,
      {
        id: `${organizationId}-topup`,
        amountCents: 100,
      },
      periodStart,
    );
    const weekUsd = (5_000 * rate.microsPerToken) / 1_000_000;
    await reserveModelCredits(prisma, organizationId, weekUsd, undefined, periodStart);
    const spent = await planTokenBalance(prisma, organizationId, 1_000, periodStart);
    expect(spent.weekUsedPercent).toBe(100);
    expect(spent.weekRemainingTokens).toBe(0);
    expect(spent.monthUsedPercent).toBe(25);
    await expect(
      reserveModelCredits(prisma, organizationId, 0.5, undefined, periodStart),
    ).resolves.toEqual(expect.any(String));

    await reserveModelCredits(prisma, organizationId, 0.5, undefined, periodStart);
    await expect(
      reserveModelCredits(prisma, organizationId, 0.5, undefined, periodStart),
    ).rejects.toThrow(WEEK_TOKENS_EXHAUSTED_ERROR);
  });
});
