import type { PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";

async function hostedSaas(prisma: PrismaClient): Promise<boolean> {
  const settings = await runAsSystem("read SaaS mode for prepaid plans", () =>
    prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { saasMode: true },
    }),
  );
  return settings?.saasMode === "hosted_only";
}

const CAPTURED_STATUSES = new Set(["captured", "partially_refunded"]);
const MONTH_MS = 31 * 86_400_000;
const YEAR_MS = 365 * 86_400_000;
const LIVE_STATUSES = new Set(["trialing", "active"]);

export type HostedPlanRef = {
  id: string;
  name: string;
  kind: string;
  monthlyPriceMinor: number | null;
  annualPriceMinor: number | null;
};

type HostedPaymentRef = {
  kind: string;
  planId: string | null;
  amountMinor: number;
  status: string;
  createdAt: Date;
  providerPaymentId?: string;
};

type PrepaidPlanPeriod = {
  start: Date;
  end: Date;
  yearly: boolean;
  plan: HostedPlanRef;
};

function yearlyPayment(plan: HostedPlanRef, amountMinor: number): boolean {
  return (
    plan.annualPriceMinor !== null &&
    amountMinor === plan.annualPriceMinor &&
    plan.monthlyPriceMinor !== plan.annualPriceMinor
  );
}

/** A captured payment that bought a subscription plan, even when Razorpay stored it as a credit pack. */
export function hostedPlanForPayment(
  payment: HostedPaymentRef,
  plans: HostedPlanRef[],
): HostedPlanRef | null {
  if (!CAPTURED_STATUSES.has(payment.status)) return null;
  if (payment.planId) {
    const named = plans.find((plan) => plan.id === payment.planId);
    return named?.kind === "subscription" ? named : null;
  }
  if (payment.kind !== "subscription") return null;
  const subscriptions = plans.filter((plan) => plan.kind === "subscription");
  return subscriptions.length === 1 ? (subscriptions[0] ?? null) : null;
}

export function prepaidPlanPeriod(
  payment: HostedPaymentRef,
  plan: HostedPlanRef,
  now: Date,
): PrepaidPlanPeriod | null {
  const yearly = yearlyPayment(plan, payment.amountMinor);
  const start = payment.createdAt;
  const end = new Date(start.getTime() + (yearly ? YEAR_MS : MONTH_MS));
  if (end <= now) return null;
  return { start, end, yearly, plan };
}

export async function loadHostedPlans(prisma: PrismaClient): Promise<HostedPlanRef[]> {
  return runAsSystem("list SaaS plans for hosted payments", () =>
    prisma.saasPlan.findMany({
      select: {
        id: true,
        name: true,
        kind: true,
        monthlyPriceMinor: true,
        annualPriceMinor: true,
      },
    }),
  );
}

export async function latestHostedPlanPayment(
  prisma: PrismaClient,
  organizationId: string,
  now = new Date(),
): Promise<{
  payment: HostedPaymentRef & { providerPaymentId: string; refundedMinor: number };
  period: PrepaidPlanPeriod;
} | null> {
  const [payments, plans] = await Promise.all([
    runAsSystem("read hosted plan payments", () =>
      prisma.billingPaymentRecord.findMany({
        where: {
          organizationId,
          status: { in: ["captured", "partially_refunded"] },
        },
        orderBy: { createdAt: "desc" },
      }),
    ),
    loadHostedPlans(prisma),
  ]);
  for (const payment of payments) {
    const plan = hostedPlanForPayment(payment, plans);
    if (!plan) continue;
    const period = prepaidPlanPeriod(payment, plan, now);
    if (!period) continue;
    return { payment, period };
  }
  return null;
}

/** Keep a prepaid hosted period when Razorpay has no subscription snapshot. */
export async function keepPrepaidBillingPeriod(
  prisma: PrismaClient,
  customerId: string,
  now = new Date(),
): Promise<boolean> {
  if (!(await hostedSaas(prisma))) return false;
  const account = await prisma.billingAccount.findUnique({
    where: { customerId },
    select: {
      organizationId: true,
      subscriptionId: true,
      currentPeriodEndsAt: true,
    },
  });
  if (!account || account.subscriptionId) return false;
  if (account.currentPeriodEndsAt && account.currentPeriodEndsAt > now) return true;
  return (await latestHostedPlanPayment(prisma, account.organizationId, now)) !== null;
}

/** Mark the paid period from a captured plan payment when there is no live subscription. */
export async function activatePrepaidPlanPeriod(
  prisma: PrismaClient,
  organizationId: string,
  now = new Date(),
): Promise<PrepaidPlanPeriod | null> {
  if (!(await hostedSaas(prisma))) return null;
  const latest = await latestHostedPlanPayment(prisma, organizationId, now);
  if (!latest) return null;
  const account = await runAsSystem("read billing account for prepaid plan", () =>
    prisma.billingAccount.findUnique({
      where: { organizationId },
      select: {
        status: true,
        subscriptionId: true,
        currentPeriodEndsAt: true,
        subscribedAt: true,
        paidAt: true,
      },
    }),
  );
  if (!account) return latest.period;
  if (account.subscriptionId && LIVE_STATUSES.has(account.status ?? "")) return latest.period;
  const periodEnd =
    account.currentPeriodEndsAt && account.currentPeriodEndsAt > latest.period.end
      ? account.currentPeriodEndsAt
      : latest.period.end;
  await runAsSystem("activate prepaid hosted plan period", () =>
    prisma.billingAccount.update({
      where: { organizationId },
      data: {
        status: "active",
        byokInterval: latest.period.yearly ? "year" : "month",
        ...(latest.period.plan.id === "base"
          ? { byokTier: "standard" }
          : latest.period.plan.id === "max" ||
              latest.period.plan.id === "pro" ||
              latest.period.plan.id === "ultra"
            ? { byokTier: latest.period.plan.id }
            : {}),
        currentPeriodStartsAt: latest.period.start,
        currentPeriodEndsAt: periodEnd,
        cancelAtPeriodEnd: false,
        endedAt: null,
        ...(account.subscribedAt ? {} : { subscribedAt: latest.period.start }),
        ...(account.paidAt ? {} : { paidAt: latest.period.start }),
      },
    }),
  );
  return latest.period;
}
