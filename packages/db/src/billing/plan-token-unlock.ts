import {
  limitUsedPercent,
  microsToPlatformTokens,
  planWeekTokenAmounts,
  platformTokensToMicros,
  weeklyPlanTokens,
} from "@rakazo/contracts";
import type { PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { hasBillingAccess } from "./billing.js";
import {
  activatePrepaidPlanPeriod,
  hostedPlanForPayment,
  latestHostedPlanPayment,
  loadHostedPlans,
} from "./hosted-plan-payment.js";
import { expireCreditLots, prepareCreditLots, setExpiredCredits } from "./model-credit-lots.js";
import { creditAccount, reconcileCreditPurchase } from "./model-credits.js";
import { billingMonthWindow, billingWeekWindow, weekPlanTokens } from "./plan-token-schedule.js";
import {
  currentPlatformTokenRates,
  isHostedSaas,
  loadPlatformTokenRates,
  rateAt,
} from "./platform-tokens.js";

const PLAN_WEEK_PREFIX = "plan-week:";
const LEGACY_PLAN_SOURCE = "purchase:saas-payment:";

type PlanTokenWindow = {
  monthlyLimitTokens: number;
  weeklyLimitTokens: number;
  weekTokens: number;
  weekIndex: number;
  weekResetsAt: Date;
  monthResetsAt: Date;
  weekPurchaseId: string;
  /** This week's extra tokens from an admin grant above the paid plan, in a lot of their own. */
  upgrade?: { tokens: number; purchaseId: string };
};

/** The hosted plan an admin grant of each tier stands for. */
const planIdForTier = (tier: string) => (tier === "standard" ? "base" : tier);

/** The highest running admin grant's plan, when it includes more tokens than the paid plan. */
async function grantedPlanAbove(
  prisma: PrismaClient,
  organizationId: string,
  paidMonthlyTokens: number,
  now: Date,
) {
  const grants = await runAsSystem("read admin plan grants for plan tokens", () =>
    prisma.freeByokTier.findMany({
      where: { organizationId, expiresAt: { gt: now } },
      select: { tier: true },
    }),
  );
  if (grants.length === 0) return null;
  const plans = await runAsSystem("read granted SaaS plans", () =>
    prisma.saasPlan.findMany({
      where: { id: { in: grants.map((grant) => planIdForTier(grant.tier)) }, kind: "subscription" },
    }),
  );
  let best: { id: string; monthlyTokens: number } | null = null;
  for (const plan of plans) {
    const monthlyTokens = includedPlanTokens(plan);
    if (monthlyTokens > (best?.monthlyTokens ?? paidMonthlyTokens))
      best = { id: plan.id, monthlyTokens };
  }
  return best;
}

function includedPlanTokens(plan: {
  includedPlatformTokens: bigint | null;
  includedCreditMicros: bigint;
  computerAllowanceCents: number;
}): number {
  if (plan.includedPlatformTokens !== null) return Number(plan.includedPlatformTokens);
  return Number(plan.includedCreditMicros + BigInt(plan.computerAllowanceCents) * 10_000n) / 1000;
}

function yearlyPeriod(periodStart: Date, periodEnd: Date): boolean {
  return periodEnd.getTime() - periodStart.getTime() > 32 * 86_400_000;
}

async function expireLotsForSources(
  prisma: PrismaClient,
  organizationId: string,
  sources: { startsWith: string } | { in: string[] },
  now: Date,
) {
  await creditAccount(prisma, organizationId);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "organizationId" FROM model_credit_accounts WHERE "organizationId"=${organizationId} FOR UPDATE`;
    await prepareCreditLots(tx, organizationId, now);
    const entries = await tx.modelCreditEntry.findMany({
      where: { organizationId, source: sources },
      select: { id: true },
    });
    for (const entry of entries) {
      const lot = await tx.modelCreditLot.findUnique({ where: { id: entry.id } });
      if (!lot || lot.availableMicros <= 0n) continue;
      const expiredMicros = lot.expiredMicros + lot.availableMicros;
      await tx.modelCreditLot.update({
        where: { id: lot.id },
        data: {
          availableMicros: 0n,
          expiredMicros,
          expiresAt: lot.expiresAt && lot.expiresAt <= now ? lot.expiresAt : now,
        },
      });
      await setExpiredCredits(tx, lot.id, expiredMicros);
    }
    await expireCreditLots(tx, organizationId, now);
  });
}

async function freezeLegacyPlanLots(prisma: PrismaClient, organizationId: string, now: Date) {
  await expireLotsForSources(prisma, organizationId, { startsWith: LEGACY_PLAN_SOURCE }, now);
}

async function freezePlanPaymentTopUpLots(prisma: PrismaClient, organizationId: string, now: Date) {
  const payments = await runAsSystem("read plan payments granted as top-ups", () =>
    prisma.billingPaymentRecord.findMany({
      where: { organizationId, status: { in: ["captured", "partially_refunded"] } },
      select: {
        providerPaymentId: true,
        kind: true,
        planId: true,
        amountMinor: true,
        status: true,
        createdAt: true,
      },
    }),
  );
  const plans = await loadHostedPlans(prisma);
  const sources = payments
    .filter((payment) => hostedPlanForPayment(payment, plans))
    .map((payment) => `purchase:${payment.providerPaymentId}`);
  if (sources.length === 0) return;
  await expireLotsForSources(prisma, organizationId, { in: sources }, now);
}

async function activePlanEntitlement(
  prisma: PrismaClient,
  organizationId: string,
  now: Date,
): Promise<PlanTokenWindow | null> {
  const [account, hostedPayment] = await Promise.all([
    runAsSystem("read billing account for plan tokens", () =>
      prisma.billingAccount.findUnique({
        where: { organizationId },
        select: {
          status: true,
          byokTier: true,
          byokInterval: true,
          currentPeriodStartsAt: true,
          currentPeriodEndsAt: true,
        },
      }),
    ),
    latestHostedPlanPayment(prisma, organizationId, now),
  ]);
  const payment = hostedPayment?.payment ?? null;
  if (!account) return null;
  if (!hasBillingAccess(account.status) && !hostedPayment) return null;

  const periodStart =
    account.currentPeriodStartsAt ?? hostedPayment?.period.start ?? payment?.createdAt ?? null;
  if (!periodStart) return null;
  const yearly =
    account.byokInterval === "year" ||
    hostedPayment?.period.yearly === true ||
    (account.currentPeriodStartsAt &&
      account.currentPeriodEndsAt &&
      yearlyPeriod(account.currentPeriodStartsAt, account.currentPeriodEndsAt));
  const periodEnd =
    account.currentPeriodEndsAt ??
    hostedPayment?.period.end ??
    new Date(periodStart.getTime() + (yearly ? 365 : 31) * 86_400_000);
  const month = billingMonthWindow(periodStart, periodEnd, now);
  if (!month) return null;
  const week = billingWeekWindow(month, now);
  if (!week) return null;

  const planId = hostedPayment?.period.plan.id ?? payment?.planId ?? null;
  const plan = planId
    ? await runAsSystem("read SaaS plan for token unlock", () =>
        prisma.saasPlan.findUnique({ where: { id: planId } }),
      )
    : null;
  const paidMonthlyTokens = plan && plan.kind === "subscription" ? includedPlanTokens(plan) : 0;
  // An admin grant raises a paying customer's limits; the payment and its plan stay as they are.
  if (paidMonthlyTokens <= 0) return null;
  const granted = await grantedPlanAbove(prisma, organizationId, paidMonthlyTokens, now);
  const monthlyTokens = granted?.monthlyTokens ?? paidMonthlyTokens;

  const keptFraction =
    payment && payment.amountMinor > 0
      ? Math.max(0, payment.amountMinor - payment.refundedMinor) / payment.amountMinor
      : 1;
  const weekTokens = weekPlanTokens(paidMonthlyTokens, week.index) * keptFraction;
  const weekPurchaseId = `${PLAN_WEEK_PREFIX}${organizationId}:${week.start.toISOString()}`;
  return {
    monthlyLimitTokens: monthlyTokens,
    weeklyLimitTokens: weeklyPlanTokens(monthlyTokens),
    weekTokens,
    weekIndex: week.index,
    weekResetsAt: week.end,
    monthResetsAt: month.end,
    weekPurchaseId,
    ...(granted
      ? {
          upgrade: {
            tokens:
              weekPlanTokens(granted.monthlyTokens, week.index) -
              weekPlanTokens(paidMonthlyTokens, week.index),
            purchaseId: `${weekPurchaseId}:grant:${granted.id}`,
          },
        }
      : {}),
  };
}

/**
 * Unlock this week's plan tokens, expire finished weeks, and keep a yearly payment from
 * making later months spendable. Top-up lots stay outside this schedule.
 */
export async function unlockPlanTokens(
  prisma: PrismaClient,
  organizationId: string,
  now = new Date(),
): Promise<PlanTokenWindow | null> {
  if (!(await isHostedSaas(prisma))) return null;
  await activatePrepaidPlanPeriod(prisma, organizationId, now);
  await freezeLegacyPlanLots(prisma, organizationId, now);
  await freezePlanPaymentTopUpLots(prisma, organizationId, now);
  const window = await activePlanEntitlement(prisma, organizationId, now);
  if (!window) return window;
  const versions = await loadPlatformTokenRates(prisma);
  const rate = rateAt(versions, now);
  const lots = [
    { id: window.weekPurchaseId, tokens: window.weekTokens },
    ...(window.upgrade ? [{ id: window.upgrade.purchaseId, tokens: window.upgrade.tokens }] : []),
  ];
  for (const lot of lots) {
    if (lot.tokens <= 0) continue;
    const amountMicros = platformTokensToMicros(lot.tokens, rate.microsPerToken);
    await reconcileCreditPurchase(
      prisma,
      organizationId,
      {
        id: lot.id,
        amountCents: Math.round(Number(amountMicros) / 10_000),
        expiresAt: window.weekResetsAt.toISOString(),
      },
      now,
    );
  }
  return window;
}

export async function planTokenBalance(
  prisma: PrismaClient,
  organizationId: string,
  remainingTokens: number,
  now = new Date(),
): Promise<{
  weeklyLimitTokens?: number;
  monthlyLimitTokens?: number;
  weekRemainingTokens?: number;
  weekResetsAt?: string;
  monthResetsAt?: string;
  weekUsedPercent?: number;
  monthUsedPercent?: number;
  topUpTokens?: number;
}> {
  if (!(await isHostedSaas(prisma))) return {};
  const window = await activePlanEntitlement(prisma, organizationId, now);
  const rate = await currentPlatformTokenRates(prisma, now);
  const lots = await runAsSystem("read lasting token lots", () =>
    prisma.modelCreditLot.findMany({
      where: { organizationId, expiresAt: null, availableMicros: { gt: 0n } },
      select: { availableMicros: true },
    }),
  );
  const topUpMicros = lots.reduce((sum, lot) => sum + Number(lot.availableMicros), 0);
  const topUpTokens = microsToPlatformTokens(topUpMicros, rate.microsPerToken);
  if (!window) return topUpTokens > 0 ? { topUpTokens } : {};
  const weekRemaining = Math.max(
    0,
    Math.min(window.weeklyLimitTokens, remainingTokens - topUpTokens),
  );
  const laterWeeks = planWeekTokenAmounts(window.monthlyLimitTokens)
    .slice(window.weekIndex + 1)
    .reduce((sum, amount) => sum + amount, 0);
  const monthRemaining = Math.min(window.monthlyLimitTokens, weekRemaining + laterWeeks);
  return {
    weeklyLimitTokens: window.weeklyLimitTokens,
    monthlyLimitTokens: window.monthlyLimitTokens,
    weekRemainingTokens: weekRemaining,
    weekResetsAt: window.weekResetsAt.toISOString(),
    monthResetsAt: window.monthResetsAt.toISOString(),
    weekUsedPercent: limitUsedPercent(weekRemaining, window.weeklyLimitTokens),
    monthUsedPercent: limitUsedPercent(monthRemaining, window.monthlyLimitTokens),
    ...(topUpTokens > 0 ? { topUpTokens } : {}),
  };
}
