import { ORPCError } from "@orpc/server";
import type { BillingProvider } from "@rakazo/adapter-kit";
import type { ByokInterval, ByokTier, SaasPlanSummary } from "@rakazo/contracts";
import {
  BYOK_TIERS,
  ComputerSizeSchema,
  platformTokensToMicros,
  quoteTopUpTokens,
  SaasPlanKindSchema,
  TOP_UP_MAX_MINOR,
  TOP_UP_MIN_MINOR,
  tierForHostedPlanId,
  topUpMinMinor,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient, SaasPlan } from "@rakazo/db";
import {
  activatePrepaidPlanPeriod,
  expireRemainingPlanTokens,
  hasHostedAccess,
  hostedPlanForPayment,
  isHostedSaas,
  loadHostedPlans,
  loadPlatformTokenRates,
  organizationPlan,
  rateAt,
  reconcileCreditPurchase,
  runAsSystem,
  runningPlanPayment,
  spaceOrganizationSuspended,
  unlockPlanTokens,
  yearlyPlanPayment,
} from "@rakazo/db";

const DEFAULT_HOSTED_PLANS: Omit<SaasPlanSummary, "currency">[] = [
  {
    id: "base",
    name: "Base",
    description: "Personal use. One bot and one chat.",
    kind: "subscription",
    monthlyPriceMinor: null,
    annualPriceMinor: null,
    includedCreditCents: 0,
    includedPlatformTokens: 0,
    computerAllowanceCents: 0,
    computerSize: "standard",
    providerPlanMonthlyId: null,
    providerPlanAnnualId: null,
    features: ["One bot", "One chat"],
    sortOrder: 1,
    active: false,
    isDefaultStarter: false,
  },
  {
    id: "credits",
    name: "Credits",
    description: "Add tokens to an active subscription.",
    kind: "credit_pack",
    monthlyPriceMinor: null,
    annualPriceMinor: null,
    includedCreditCents: 0,
    includedPlatformTokens: 0,
    computerAllowanceCents: 0,
    computerSize: "standard",
    providerPlanMonthlyId: null,
    providerPlanAnnualId: null,
    features: [],
    sortOrder: 2,
    active: false,
    isDefaultStarter: false,
  },
  {
    id: "pro",
    name: "Pro",
    description: "Organizations, extra bots, and extra chats.",
    kind: "subscription",
    monthlyPriceMinor: 49900,
    annualPriceMinor: 499000,
    includedCreditCents: 1500,
    computerAllowanceCents: 500,
    computerSize: "standard",
    providerPlanMonthlyId: null,
    providerPlanAnnualId: null,
    features: [
      "Organizations, extra bots, and extra chats",
      "Instant access to all hosted AI models",
      "Automated routines and daily workflows",
      "Shared bots across web, desktop and mobile",
    ],
    sortOrder: 10,
    active: true,
    isDefaultStarter: false,
  },
  {
    id: "max",
    name: "Max",
    description: "Higher monthly token limits and faster large computers.",
    kind: "subscription",
    monthlyPriceMinor: 149900,
    annualPriceMinor: 1499000,
    includedCreditCents: 5000,
    computerAllowanceCents: 2000,
    computerSize: "large",
    providerPlanMonthlyId: null,
    providerPlanAnnualId: null,
    features: [
      "Higher monthly and weekly token limits",
      "Large cloud computers and browser automation",
      "Priority model throughput",
    ],
    sortOrder: 20,
    active: true,
    isDefaultStarter: false,
  },
];

export function saasPlanDto(row: SaasPlan): SaasPlanSummary {
  const kind = SaasPlanKindSchema.safeParse(row.kind);
  const computerSize = ComputerSizeSchema.safeParse(row.computerSize);
  const features = Array.isArray(row.features)
    ? row.features.filter((f): f is string => typeof f === "string")
    : [];
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    kind: kind.success ? kind.data : "subscription",
    currency: row.currency,
    monthlyPriceMinor: row.monthlyPriceMinor,
    annualPriceMinor: row.annualPriceMinor,
    includedCreditCents: Number(row.includedCreditMicros / 10_000n),
    includedPlatformTokens:
      row.includedPlatformTokens !== null
        ? Number(row.includedPlatformTokens)
        : Number(row.includedCreditMicros + BigInt(row.computerAllowanceCents) * 10_000n) / 1000,
    computerAllowanceCents: row.computerAllowanceCents,
    computerSize: computerSize.success ? computerSize.data : "standard",
    providerPlanMonthlyId: row.providerPlanMonthlyId,
    providerPlanAnnualId: row.providerPlanAnnualId,
    features,
    sortOrder: row.sortOrder,
    active: row.active,
    isDefaultStarter: row.isDefaultStarter,
  };
}

function defaultPlanTokens(plan: Omit<SaasPlanSummary, "currency">): number {
  return plan.includedCreditCents * 10 + plan.computerAllowanceCents * 10;
}

/** Adds any missing fixed plan: Base, Credits, Pro and Max. Saved plans stay unchanged. */
export async function seedDefaultSaasPlans(
  prisma: PrismaClient,
  fallbackCurrency = "inr",
): Promise<void> {
  await runAsSystem("seed default SaaS plans", async () => {
    const existing = await prisma.saasPlan.findMany({ select: { id: true } });
    const existingIds = new Set(existing.map((plan) => plan.id));
    const missing = DEFAULT_HOSTED_PLANS.filter((plan) => !existingIds.has(plan.id));
    if (missing.length === 0) return;
    const currency = fallbackCurrency.toLowerCase();
    await prisma.saasPlan.createMany({
      data: missing.map((plan) => ({
        id: plan.id,
        name: plan.name,
        description: plan.description,
        kind: plan.kind,
        currency,
        monthlyPriceMinor: plan.monthlyPriceMinor,
        annualPriceMinor: plan.annualPriceMinor,
        includedCreditMicros: BigInt(plan.includedCreditCents) * 10_000n,
        includedPlatformTokens: BigInt(plan.includedPlatformTokens ?? defaultPlanTokens(plan)),
        computerAllowanceCents: plan.computerAllowanceCents,
        computerSize: plan.computerSize,
        features: plan.features,
        sortOrder: plan.sortOrder,
        active: plan.active,
        isDefaultStarter: false,
      })),
      skipDuplicates: true,
    });
  });
}

export async function listActiveSaasPlans(
  prisma: PrismaClient,
  fallbackCurrency = "inr",
): Promise<SaasPlanSummary[]> {
  await seedDefaultSaasPlans(prisma, fallbackCurrency);
  const rows = await runAsSystem("list active SaaS plans", () =>
    prisma.saasPlan.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
  );
  if (rows.length > 0) return rows.map(saasPlanDto);
  const stored = await runAsSystem("count SaaS plans", () => prisma.saasPlan.count());
  if (stored > 0) return [];
  return DEFAULT_HOSTED_PLANS.filter((plan) => plan.active).map((plan) => ({
    ...plan,
    includedPlatformTokens: plan.includedPlatformTokens ?? defaultPlanTokens(plan),
    currency: fallbackCurrency.toLowerCase(),
  }));
}

export const SUSPENDED_ORGANIZATION_MESSAGE =
  "This organization is suspended. Contact support or an administrator.";

export async function isOrganizationSuspended(
  prisma: PrismaClient,
  organizationId: string,
): Promise<boolean> {
  const org = await runAsSystem("check organization suspension", () =>
    prisma.organization.findUnique({
      where: { id: organizationId },
      select: { suspendedAt: true },
    }),
  );
  return Boolean(org?.suspendedAt);
}

/** Refuses work in Spaces whose organization was suspended by an operator. */
export async function assertSpaceOrganizationNotSuspended(
  prisma: Partial<Pick<PrismaClient, "space">>,
  spaceId: string,
): Promise<void> {
  if (!prisma.space) return;
  if (await spaceOrganizationSuspended(prisma as Pick<PrismaClient, "space">, spaceId)) {
    throw new ClientError("FORBIDDEN", SUSPENDED_ORGANIZATION_MESSAGE);
  }
}

export async function syncCustomerPaymentRecords(
  prisma: PrismaClient,
  provider: Pick<
    BillingProvider,
    "describe" | "listCustomerPayments" | "cancelCustomerSubscriptions"
  >,
  customerId: string,
  organizationId: string,
): Promise<void> {
  if (!provider.listCustomerPayments) return;
  const payments = await provider.listCustomerPayments(customerId);
  if (payments.length === 0) return;
  const providerId = provider.describe().id;
  const org = await runAsSystem("find organization owner for payment sync", () =>
    prisma.member.findFirst({
      where: { organizationId, role: "owner" },
      select: { userId: true },
    }),
  );
  const plans = await loadHostedPlans(prisma);
  await runAsSystem("sync customer payment records", async () => {
    for (const payment of payments) {
      const plan = hostedPlanForPayment(
        {
          kind: payment.kind,
          planId: payment.planId,
          amountMinor: payment.amountMinor,
          status: payment.status,
          createdAt: payment.createdAt,
        },
        plans,
      );
      const kind = plan ? "subscription" : payment.kind;
      const planId = plan?.id ?? payment.planId;
      const recorded = payment.interval ? { metadata: { interval: payment.interval } } : {};
      await prisma.billingPaymentRecord.upsert({
        where: { providerPaymentId: payment.id },
        create: {
          provider: providerId,
          providerPaymentId: payment.id,
          providerOrderId: payment.orderId,
          providerInvoiceId: payment.invoiceId,
          organizationId,
          userId: org?.userId ?? null,
          customerId,
          planId,
          kind,
          amountMinor: payment.amountMinor,
          refundedMinor: payment.refundedMinor,
          currency: payment.currency,
          status: payment.status,
          refundId: payment.refundId,
          createdAt: payment.createdAt,
          ...recorded,
        },
        update: {
          organizationId,
          kind,
          refundedMinor: payment.refundedMinor,
          status: payment.status,
          ...(payment.refundId ? { refundId: payment.refundId } : {}),
          ...(planId ? { planId } : {}),
          ...recorded,
        },
      });
    }
  });
  await grantSaasPlanTokens(prisma, organizationId);
  await activatePrepaidPlanPeriod(prisma, organizationId);
  await settleFullPlanRefund(prisma, provider, customerId, organizationId);
}

/** A fully refunded plan payment ends the subscription and removes leftover plan tokens. */
async function settleFullPlanRefund(
  prisma: PrismaClient,
  provider: Pick<BillingProvider, "cancelCustomerSubscriptions">,
  customerId: string,
  organizationId: string,
) {
  if (!(await isHostedSaas(prisma))) return;
  const [payments, plans] = await Promise.all([
    runAsSystem("read payments after a possible plan refund", () =>
      prisma.billingPaymentRecord.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
      }),
    ),
    loadHostedPlans(prisma),
  ]);
  const stillPaid = runningPlanPayment(payments, plans, new Date()) !== null;
  if (stillPaid) return;
  const refundedPlan = payments.some(
    (payment) =>
      payment.status === "refunded" &&
      hostedPlanForPayment({ ...payment, status: "captured" }, plans) !== null,
  );
  if (!refundedPlan) return;
  await expireRemainingPlanTokens(prisma, organizationId);
  await provider.cancelCustomerSubscriptions(customerId);
  await runAsSystem("end billing after a full plan refund", () =>
    prisma.billingAccount.updateMany({
      where: { organizationId },
      data: {
        status: "canceled",
        cancelAtPeriodEnd: false,
        endedAt: new Date(),
      },
    }),
  );
}

/**
 * Credit packs still grant their tokens once. Subscription payments record the paid period
 * and unlock only this week's plan tokens. Existing subscription grants are lowered on refund.
 */
async function grantSaasPlanTokens(prisma: PrismaClient, organizationId: string) {
  if (!(await isHostedSaas(prisma))) return;
  const payments = await runAsSystem("read SaaS payments for token grants", () =>
    prisma.billingPaymentRecord.findMany({
      where: {
        organizationId,
        status: { in: ["captured", "partially_refunded", "refunded"] },
      },
    }),
  );
  const versions = payments.length > 0 ? await loadPlatformTokenRates(prisma) : [];
  const hostedPlans = await loadHostedPlans(prisma);
  for (const payment of payments) {
    // Credited earlier at face value in US cents; re-granted below at the paid currency's rate.
    const faceValueGrant = await runAsSystem("check existing credit purchase", () =>
      prisma.modelCreditEntry.findUnique({
        where: { source: `purchase:${payment.providerPaymentId}` },
        select: { id: true },
      }),
    );
    const hostedPlan = hostedPlanForPayment(payment, hostedPlans);
    let tokens = 0;
    let plan: Awaited<ReturnType<typeof findPlanForCheckout>> | null = null;
    const paidPlanId = hostedPlan?.id ?? payment.planId;
    if (paidPlanId) {
      const paidPlan = await runAsSystem("read paid SaaS plan", () =>
        prisma.saasPlan.findUnique({ where: { id: paidPlanId } }),
      );
      plan = paidPlan ? saasPlanDto(paidPlan) : null;
    }
    if (plan?.kind === "subscription" || hostedPlan) {
      if (faceValueGrant) continue;
      const existing = await runAsSystem("check existing subscription token grant", () =>
        prisma.modelCreditEntry.findUnique({
          where: { source: `purchase:saas-payment:${payment.providerPaymentId}` },
          select: { id: true },
        }),
      );
      if (!existing) continue;
      tokens = plan?.includedPlatformTokens ?? 0;
      if (plan && yearlyPlanPayment(plan, payment)) tokens *= 12;
    } else if (plan?.kind === "credit_pack" && (plan.includedPlatformTokens ?? 0) > 0) {
      tokens = plan.includedPlatformTokens ?? 0;
    } else {
      const keptMinor = Math.max(0, payment.amountMinor - payment.refundedMinor);
      tokens = quoteTopUpTokens(keptMinor, payment.currency, rateAt(versions, payment.createdAt));
    }
    if (tokens <= 0 && (plan?.kind === "subscription" || hostedPlan)) continue;
    const keptFraction =
      payment.amountMinor > 0
        ? Math.max(0, payment.amountMinor - payment.refundedMinor) / payment.amountMinor
        : 0;
    // Use the conversion in effect when the payment was made, so later rate changes keep the grant.
    const paymentRate = rateAt(versions, payment.createdAt);
    const grantedTokens =
      plan?.kind === "subscription" ||
      hostedPlan ||
      (plan?.kind === "credit_pack" && (plan.includedPlatformTokens ?? 0) > 0)
        ? tokens * keptFraction
        : tokens;
    const amountMicros = platformTokensToMicros(grantedTokens, paymentRate.microsPerToken);
    await reconcileCreditPurchase(prisma, organizationId, {
      id: faceValueGrant ? payment.providerPaymentId : `saas-payment:${payment.providerPaymentId}`,
      amountCents: Math.round(Number(amountMicros) / 10_000),
    });
  }
  await unlockPlanTokens(prisma, organizationId);
}

export async function findPlanForCheckout(
  prisma: PrismaClient,
  planId: string,
  fallbackCurrency = "inr",
): Promise<SaasPlanSummary> {
  const row = await runAsSystem("read SaaS plan for checkout", () =>
    prisma.saasPlan.findUnique({ where: { id: planId } }),
  );
  if (row) {
    if (!row.active) throw new ClientError("BAD_REQUEST", "This plan is not available");
    return saasPlanDto(row);
  }
  const fallback = DEFAULT_HOSTED_PLANS.find((entry) => entry.id === planId);
  if (!fallback) throw new ClientError("NOT_FOUND", "Plan not found");
  return {
    ...fallback,
    includedPlatformTokens: defaultPlanTokens(fallback),
    currency: fallbackCurrency.toLowerCase(),
  };
}

export function assertTopUpAmount(amountMinor: number, currency?: string): void {
  const minMinor = currency ? topUpMinMinor(currency) : TOP_UP_MIN_MINOR;
  if (!Number.isInteger(amountMinor) || amountMinor < minMinor || amountMinor > TOP_UP_MAX_MINOR) {
    throw new ClientError("BAD_REQUEST", "Enter a recharge amount within the allowed range");
  }
}

/**
 * Purchases credited at face value in US cents. Hosted payments are left to
 * `grantSaasPlanTokens`, which converts them from the currency the customer paid in.
 */
export async function selfHostedCreditPurchases(
  prisma: PrismaClient,
  provider: Pick<BillingProvider, "listCreditPurchases">,
  customerId: string,
): Promise<{ id: string; amountCents: number }[]> {
  if (!provider.listCreditPurchases || (await isHostedSaas(prisma))) return [];
  return provider.listCreditPurchases(customerId);
}

export async function hostedBillingDetails(
  prisma: PrismaClient,
  organizationId: string,
  balanceMicros: bigint,
): Promise<{
  access: boolean;
  byokTier: ByokTier;
  hostedPlanId: string | null;
  hostedPlanName: string | null;
  currentPeriodEndsAt?: string;
  recentPayments: {
    id: string;
    createdAt: string;
    amountMinor: number;
    currency: string;
    status: string;
    planName: string | null;
  }[];
}> {
  const [payments, plans, plan] = await Promise.all([
    runAsSystem("read hosted payment history", () =>
      prisma.billingPaymentRecord.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
        take: 8,
      }),
    ),
    loadHostedPlans(prisma),
    organizationPlan(prisma, organizationId),
  ]);
  const named = plan.planId
    ? (plans.find((entry) => entry.id === plan.planId) ??
      DEFAULT_HOSTED_PLANS.find((entry) => entry.id === plan.planId))
    : undefined;
  const endsAt = plan.status === "complimentary" ? plan.grantEndsAt : plan.period?.end;
  // Ultra uses Max's plan when the catalog has no Ultra plan; the customer still sees Ultra.
  const hostedPlanName =
    plan.tier === "ultra" && plan.planId === "max" ? BYOK_TIERS.ultra.name : (named?.name ?? null);
  return {
    access: hasHostedAccess(plan, balanceMicros),
    byokTier: plan.tier && plan.tier !== "credits" ? plan.tier : "standard",
    hostedPlanId: plan.planId,
    hostedPlanName,
    ...(endsAt ? { currentPeriodEndsAt: endsAt.toISOString() } : {}),
    recentPayments: payments.map((payment) => ({
      id: payment.id,
      createdAt: payment.createdAt.toISOString(),
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      status: payment.status,
      planName: hostedPlanForPayment(payment, plans)?.name ?? null,
    })),
  };
}

export async function organizationHasActivePlan(
  prisma: PrismaClient,
  organizationId: string,
): Promise<boolean> {
  return (await organizationPlan(prisma, organizationId)).planId !== null;
}

/** Credit packs need an active plan, and an active plan cannot buy another subscription. */
export async function assertPlanCheckoutAllowed(
  prisma: PrismaClient,
  organizationId: string,
  plan: Pick<SaasPlanSummary, "id" | "kind">,
): Promise<void> {
  const current = await organizationPlan(prisma, organizationId);
  if (plan.kind === "credit_pack") {
    if (!current.planId)
      throw new ClientError("BAD_REQUEST", "Subscribe to a plan before adding credits");
    return;
  }
  if (current.planId) throw new ClientError("CONFLICT", "Already subscribed");
}

export function resolvePlanPriceMinor(plan: SaasPlanSummary, interval: ByokInterval): number {
  if (interval === "year") {
    if (!plan.annualPriceMinor || plan.annualPriceMinor <= 0) {
      throw new ClientError("BAD_REQUEST", "This plan has no yearly price");
    }
    return plan.annualPriceMinor;
  }
  if (!plan.monthlyPriceMinor || plan.monthlyPriceMinor <= 0) {
    throw new ClientError("BAD_REQUEST", "Plan price is not configured");
  }
  return plan.monthlyPriceMinor;
}

export async function runRefundPayment(
  provider: Pick<BillingProvider, "refundPayment">,
  input: { paymentId: string; amountMinor?: number; reason?: string; idempotencyKey: string },
) {
  if (!provider.refundPayment) {
    throw new ClientError(
      "BAD_REQUEST",
      "Refunds are not supported by the configured payment provider",
    );
  }
  return provider.refundPayment(input);
}

export async function runSaasPlanCheckout(input: {
  prisma: PrismaClient;
  provider: BillingProvider;
  plan: SaasPlanSummary;
  interval: ByokInterval;
  paymentMethod?: "upi" | "card" | "all";
  priceMinor: number;
  customerId: string;
  customerEmail: string;
  successUrl: string;
  cancelUrl: string;
}) {
  const {
    provider,
    plan,
    interval,
    paymentMethod,
    priceMinor,
    customerId,
    customerEmail,
    successUrl,
    cancelUrl,
  } = input;
  const directUpiPrepaid =
    paymentMethod === "upi" &&
    provider.describe().id === "razorpay" &&
    Boolean(provider.createCreditCheckout);
  if (plan.kind === "credit_pack" || directUpiPrepaid) {
    if (!provider.createCreditCheckout) throw new ORPCError("NOT_FOUND");
    const periodLabel = interval === "year" ? "Annual" : "Monthly";
    return provider.createCreditCheckout({
      customerId,
      amountCents: priceMinor,
      monthly: false,
      currency: plan.currency,
      providerPlanId: plan.providerPlanMonthlyId ?? undefined,
      planId: plan.id,
      ...(plan.kind === "subscription"
        ? { interval: plan.annualPriceMinor ? interval : ("month" as const) }
        : {}),
      description: plan.kind === "subscription" ? `${plan.name} (${periodLabel})` : plan.name,
      customerEmail,
      successUrl,
      cancelUrl,
    });
  }
  if (!provider.createByokCheckout) throw new ORPCError("NOT_FOUND");
  const providerPlanId =
    (interval === "year" ? plan.providerPlanAnnualId : plan.providerPlanMonthlyId) ?? undefined;
  return provider.createByokCheckout({
    customerId,
    amountCents: plan.includedCreditCents > 0 ? plan.includedCreditCents : priceMinor,
    amountMinor: priceMinor,
    currency: plan.currency,
    interval,
    tier: tierForHostedPlanId(plan.id),
    providerPlanId,
    planId: plan.id,
    description: plan.name,
    customerEmail,
    successUrl,
    cancelUrl,
  });
}
