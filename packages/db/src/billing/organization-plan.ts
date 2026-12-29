import type { AdminCustomerPlanStatus, ByokTier } from "@rakazo/contracts";
import { ByokTierSchema, hostedPlanIdForTier, tierForHostedPlanId } from "@rakazo/contracts";
import type { BillingPaymentRecord, PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { byokFreeUntil, hasBillingAccess } from "./billing.js";
import type { HostedPlanRef } from "./hosted-plan-payment.js";
import {
  hostedPlanForPayment,
  loadHostedPlans,
  runningPlanPayment,
} from "./hosted-plan-payment.js";
import { isHostedSaas } from "./platform-tokens.js";

const PAST_DUE_STATUSES = new Set(["past_due", "unpaid"]);
const DAY_MS = 86_400_000;
const TIERS: readonly string[] = ByokTierSchema.options;

export type OrganizationPlan = {
  status: AdminCustomerPlanStatus;
  /** The hosted plan in effect; null without one. */
  planId: string | null;
  /** The tier in effect, or "credits" for a monthly credit subscription. */
  tier: ByokTier | "credits" | null;
  period: { start: Date; end: Date } | null;
  source: "subscription" | "prepaid" | "grant" | null;
  /** When the admin grant that sets this plan ends. */
  grantEndsAt: Date | null;
  /** What the organization pays for, before any grant raises it. */
  paid: { planId: string; payment: BillingPaymentRecord | null } | null;
};

const ORGANIZATION_PLAN_SELECT = {
  id: true,
  suspendedAt: true,
  billing: {
    select: {
      status: true,
      subscriptionId: true,
      byokTier: true,
      byokInterval: true,
      creditAmountCents: true,
      subscribedAt: true,
      currentPeriodStartsAt: true,
      currentPeriodEndsAt: true,
    },
  },
  modelCredits: {
    select: {
      byokFreeUntil: true,
      freeByokTiers: { select: { tier: true, expiresAt: true } },
    },
  },
} as const;

type PlanOrganization = {
  suspendedAt: Date | null;
  billing: {
    status: string | null;
    subscriptionId?: string | null;
    byokTier: string | null;
    byokInterval?: string | null;
    creditAmountCents: number | null;
    subscribedAt?: Date | null;
    currentPeriodStartsAt?: Date | null;
    currentPeriodEndsAt?: Date | null;
  } | null;
  modelCredits: {
    byokFreeUntil: Date | null;
    freeByokTiers: readonly { tier: string; expiresAt: Date }[];
  } | null;
};

export type OrganizationPlanDb = Pick<
  PrismaClient,
  "organization" | "deploymentSettings" | "billingPaymentRecord" | "saasPlan"
>;

/** The plan an organization has now, from its subscription, prepaid payments and admin grants. */
export async function organizationPlan(
  prisma: OrganizationPlanDb,
  organizationId: string,
  now = new Date(),
): Promise<OrganizationPlan> {
  const plans = await organizationPlans(prisma, [organizationId], now);
  return plans.get(organizationId) ?? noPlan("free");
}

/** `organizationPlan` for many organizations in a few reads. */
export async function organizationPlans(
  prisma: OrganizationPlanDb,
  organizationIds: readonly string[],
  now = new Date(),
): Promise<Map<string, OrganizationPlan>> {
  if (organizationIds.length === 0) return new Map();
  const ids = [...organizationIds];
  const [organizations, hosted] = await Promise.all([
    runAsSystem("read organizations for their plans", () =>
      prisma.organization.findMany({
        where: { id: { in: ids } },
        select: ORGANIZATION_PLAN_SELECT,
      }),
    ),
    isHostedSaas(prisma),
  ]);
  const [payments, saasPlans] = hosted
    ? await Promise.all([
        runAsSystem("read plan payments for organization plans", () =>
          prisma.billingPaymentRecord.findMany({
            where: {
              organizationId: { in: ids },
              status: { in: ["captured", "partially_refunded", "refunded"] },
            },
            orderBy: { createdAt: "desc" },
          }),
        ),
        loadHostedPlans(prisma),
      ])
    : [[], []];
  const paymentsByOrganization = new Map<string, BillingPaymentRecord[]>();
  for (const payment of payments) {
    if (!payment.organizationId) continue;
    const list = paymentsByOrganization.get(payment.organizationId) ?? [];
    list.push(payment);
    paymentsByOrganization.set(payment.organizationId, list);
  }
  return new Map(
    organizations.map((organization) => [
      organization.id,
      resolveOrganizationPlan(
        organization,
        hosted
          ? { payments: paymentsByOrganization.get(organization.id) ?? [], plans: saasPlans }
          : null,
        now,
      ),
    ]),
  );
}

function noPlan(status: AdminCustomerPlanStatus): OrganizationPlan {
  return {
    status,
    planId: null,
    tier: null,
    period: null,
    source: null,
    grantEndsAt: null,
    paid: null,
  };
}

function highestGrant(organization: PlanOrganization, now: Date) {
  for (const tier of [...ByokTierSchema.options].reverse()) {
    const grant = organization.modelCredits?.freeByokTiers?.find(
      (grant) => grant.tier === tier && grant.expiresAt > now,
    );
    if (grant) return { tier, expiresAt: grant.expiresAt };
  }
  return null;
}

function resolveOrganizationPlan(
  organization: PlanOrganization,
  hosted: { payments: BillingPaymentRecord[]; plans: HostedPlanRef[] } | null,
  now: Date,
): OrganizationPlan {
  if (organization.suspendedAt) return noPlan("suspended");
  const account = organization.billing;
  const status = account?.status ?? null;
  const grant = highestGrant(organization, now);
  const paid = paidPlan(account, hosted, now);
  const grantPlanId = (tier: ByokTier) => hostedPlanFor(tier, hosted?.plans);

  if (paid) {
    const paidStatus =
      status === "trialing" && paid.source === "subscription" ? "trialing" : "paid";
    const base = {
      status: paidStatus as AdminCustomerPlanStatus,
      period: paid.period,
      paid: { planId: paid.planId, payment: paid.payment },
    };
    if (grant && paid.tier !== "credits" && TIERS.indexOf(grant.tier) > TIERS.indexOf(paid.tier)) {
      return {
        ...base,
        planId: grantPlanId(grant.tier),
        tier: grant.tier,
        source: "grant",
        grantEndsAt: grant.expiresAt,
      };
    }
    return {
      ...base,
      planId: paid.planId,
      tier: paid.tier,
      source: paid.source,
      grantEndsAt: null,
    };
  }

  if (status && PAST_DUE_STATUSES.has(status)) return noPlan("past_due");
  const compUntil = organization.modelCredits
    ? byokFreeUntil(organization.modelCredits, now)
    : null;
  if (compUntil) {
    const tier = grant?.tier ?? "standard";
    const endsAt = grant?.expiresAt ?? compUntil;
    return {
      status: "complimentary",
      planId: grantPlanId(tier),
      tier,
      period: calendarMonth(now, endsAt),
      source: "grant",
      grantEndsAt: compUntil,
      paid: null,
    };
  }
  return noPlan(status === "canceled" ? "canceled" : "free");
}

function paidPlan(
  account: PlanOrganization["billing"],
  hosted: { payments: BillingPaymentRecord[]; plans: HostedPlanRef[] } | null,
  now: Date,
) {
  const status = account?.status ?? null;
  const live = hasBillingAccess(status);
  const running = hosted ? runningPlanPayment(hosted.payments, hosted.plans, now) : null;

  const latestPlanPayment = hosted
    ? hosted.payments.find(
        (payment) =>
          hostedPlanForPayment({ ...payment, status: "captured" }, hosted.plans) !== null,
      )
    : undefined;
  // UPI and other prepaid plan payments are stored as credit packs. A leftover subscription id
  // from an earlier card plan must not keep that prepaid period open after it ends.
  const prepaidEntitlement = latestPlanPayment != null && latestPlanPayment.kind !== "subscription";
  const prepaidHistory =
    hosted?.payments.some(
      (payment) =>
        payment.kind !== "subscription" &&
        hostedPlanForPayment({ ...payment, status: "captured" }, hosted.plans) !== null,
    ) ?? false;
  const lapsed =
    hosted !== null &&
    (prepaidEntitlement || !account?.subscriptionId) &&
    account?.currentPeriodEndsAt != null &&
    account.currentPeriodEndsAt <= now;

  if (prepaidEntitlement) {
    if (!running || (status && PAST_DUE_STATUSES.has(status))) return null;
    const { start, end, plan } = running.period;
    const storedEnd = live ? account?.currentPeriodEndsAt : null;
    return {
      planId: plan.id,
      tier: tierForHostedPlanId(plan.id),
      source: "prepaid" as const,
      period: { start, end: storedEnd && storedEnd > end ? storedEnd : end },
      payment: running.payment,
    };
  }

  if (account && live && !prepaidHistory && !lapsed) {
    if (account.creditAmountCents) {
      return {
        planId: "credits",
        tier: "credits" as const,
        source: "subscription" as const,
        period: subscriptionPeriod(account, running?.period, now),
        payment: running?.payment ?? null,
      };
    }
    const tier = ByokTierSchema.catch("standard").parse(account.byokTier ?? "standard");
    const tagged = running?.period.plan.id;
    const planId =
      tagged && (account.byokTier === null || tierForHostedPlanId(tagged) === tier)
        ? tagged
        : hostedPlanFor(tier, hosted?.plans);
    return {
      planId,
      tier: planId === tagged ? tierForHostedPlanId(tagged) : tier,
      source: "subscription" as const,
      period: subscriptionPeriod(account, running?.period, now),
      payment: running?.payment ?? null,
    };
  }

  if (!running || (status && PAST_DUE_STATUSES.has(status))) return null;
  const { start, end, plan } = running.period;
  const storedEnd = live ? account?.currentPeriodEndsAt : null;
  return {
    planId: plan.id,
    tier: tierForHostedPlanId(plan.id),
    source: "prepaid" as const,
    period: { start, end: storedEnd && storedEnd > end ? storedEnd : end },
    payment: running.payment,
  };
}

/** Ultra has no hosted plan of its own by default, so it uses Max's. */
function hostedPlanFor(tier: ByokTier, plans: readonly HostedPlanRef[] | undefined): string {
  const planId = hostedPlanIdForTier(tier);
  if (tier !== "ultra" || !plans?.length) return planId;
  return plans.some((plan) => plan.id === planId) ? planId : "max";
}

function subscriptionPeriod(
  account: NonNullable<PlanOrganization["billing"]>,
  payment: { start: Date; end: Date } | undefined,
  now: Date,
) {
  const start = account.currentPeriodStartsAt ?? payment?.start ?? account.subscribedAt ?? null;
  if (!start) return calendarMonth(now);
  const end =
    account.currentPeriodEndsAt ??
    payment?.end ??
    new Date(start.getTime() + (account.byokInterval === "year" ? 365 : 31) * DAY_MS);
  return { start, end };
}

/** A grant records only its end, so its tokens follow the calendar month. */
function calendarMonth(now: Date, until?: Date) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end: until && until < next ? until : next };
}
