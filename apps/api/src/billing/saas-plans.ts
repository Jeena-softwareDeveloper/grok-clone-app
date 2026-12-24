import { ORPCError } from "@orpc/server";
import type { BillingProvider } from "@rakazo/adapter-kit";
import type { ByokInterval, SaasPlanSummary } from "@rakazo/contracts";
import {
  ComputerSizeSchema,
  platformTokensToMicros,
  quoteTopUpTokens,
  SaasPlanKindSchema,
  TOP_UP_MAX_MINOR,
  TOP_UP_MIN_MINOR,
  topUpMinMinor,
} from "@rakazo/contracts";
import type { PrismaClient, SaasPlan } from "@rakazo/db";
import {
  activatePrepaidPlanPeriod,
  hasBillingAccess,
  hostedPlanForPayment,
  hostedPlatformTokenUsage,
  isHostedSaas,
  latestHostedPlanPayment,
  loadHostedPlans,
  loadPlatformTokenRates,
  rateAt,
  reconcileCreditPurchase,
  runAsSystem,
  unlockPlanTokens,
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
  const row = await runAsSystem("check space organization suspension", () =>
    prisma.space!.findUnique({
      where: { id: spaceId },
      select: { organization: { select: { suspendedAt: true } } },
    }),
  );
  if (row?.organization?.suspendedAt) {
    throw new ORPCError("FORBIDDEN", { message: SUSPENDED_ORGANIZATION_MESSAGE });
  }
}

export async function syncCustomerPaymentRecords(
  prisma: PrismaClient,
  provider: Pick<BillingProvider, "describe" | "listCustomerPayments">,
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
        },
        update: {
          organizationId,
          kind,
          refundedMinor: payment.refundedMinor,
          status: payment.status,
          ...(payment.refundId ? { refundId: payment.refundId } : {}),
          ...(planId ? { planId } : {}),
        },
      });
    }
  });
  await grantSaasPlanTokens(prisma, organizationId);
  await activatePrepaidPlanPeriod(prisma, organizationId);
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
    const purchase = await runAsSystem("check existing credit purchase", () =>
      prisma.modelCreditEntry.findUnique({
        where: { source: `purchase:${payment.providerPaymentId}` },
        select: { id: true },
      }),
    );
    if (purchase) continue;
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
      const existing = await runAsSystem("check existing subscription token grant", () =>
        prisma.modelCreditEntry.findUnique({
          where: { source: `purchase:saas-payment:${payment.providerPaymentId}` },
          select: { id: true },
        }),
      );
      if (!existing) continue;
      tokens = plan?.includedPlatformTokens ?? 0;
      if (
        plan &&
        plan.annualPriceMinor !== null &&
        payment.amountMinor === plan.annualPriceMinor &&
        plan.monthlyPriceMinor !== plan.annualPriceMinor
      )
        tokens *= 12;
    } else if (plan?.kind === "credit_pack" && (plan.includedPlatformTokens ?? 0) > 0) {
      tokens = plan.includedPlatformTokens ?? 0;
    } else {
      const keptMinor = Math.max(0, payment.amountMinor - payment.refundedMinor);
      tokens = quoteTopUpTokens(keptMinor, payment.currency, rateAt(versions, payment.createdAt));
    }
    if (tokens <= 0) continue;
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
      id: `saas-payment:${payment.providerPaymentId}`,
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
    if (!row.active) throw new ORPCError("BAD_REQUEST", { message: "This plan is not available" });
    return saasPlanDto(row);
  }
  const fallback = DEFAULT_HOSTED_PLANS.find((entry) => entry.id === planId);
  if (!fallback) throw new ORPCError("NOT_FOUND", { message: "Plan not found" });
  return {
    ...fallback,
    includedPlatformTokens: defaultPlanTokens(fallback),
    currency: fallbackCurrency.toLowerCase(),
  };
}

export function assertTopUpAmount(amountMinor: number, currency?: string): void {
  const minMinor = currency ? topUpMinMinor(currency) : TOP_UP_MIN_MINOR;
  if (!Number.isInteger(amountMinor) || amountMinor < minMinor || amountMinor > TOP_UP_MAX_MINOR) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Enter a recharge amount within the allowed range",
    });
  }
}

/** Hosted plan payments are not extra-credit purchases, even when Razorpay stored them as credit packs. */
export async function creditPurchasesWithoutPlanPayments(
  prisma: PrismaClient,
  provider: Pick<BillingProvider, "listCreditPurchases" | "listCustomerPayments">,
  customerId: string,
): Promise<{ id: string; amountCents: number }[]> {
  if (!provider.listCreditPurchases) return [];
  const purchases = await provider.listCreditPurchases(customerId);
  if (!(await isHostedSaas(prisma)) || !provider.listCustomerPayments) return purchases;
  const [payments, plans] = await Promise.all([
    provider.listCustomerPayments(customerId),
    loadHostedPlans(prisma),
  ]);
  const planPaymentIds = new Set(
    payments.filter((payment) => hostedPlanForPayment(payment, plans)).map((payment) => payment.id),
  );
  return purchases.filter((purchase) => !planPaymentIds.has(purchase.id));
}

export async function hostedBillingDetails(
  prisma: PrismaClient,
  organizationId: string,
): Promise<{
  hostedPlanId: string | null;
  hostedPlanName: string | null;
  recentPayments: {
    id: string;
    createdAt: string;
    amountMinor: number;
    currency: string;
    status: string;
    planName: string | null;
  }[];
}> {
  const [payments, plans, latest] = await Promise.all([
    runAsSystem("read hosted payment history", () =>
      prisma.billingPaymentRecord.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
        take: 8,
      }),
    ),
    loadHostedPlans(prisma),
    latestHostedPlanPayment(prisma, organizationId),
  ]);
  return {
    hostedPlanId: latest?.period.plan.id ?? null,
    hostedPlanName: latest?.period.plan.name ?? null,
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
  if (await latestHostedPlanPayment(prisma, organizationId)) return true;
  const account = await runAsSystem("read billing account for top-up", () =>
    prisma.billingAccount.findUnique({
      where: { organizationId },
      select: { status: true, currentPeriodEndsAt: true },
    }),
  );
  if (
    account &&
    hasBillingAccess(account.status) &&
    (!account.currentPeriodEndsAt || account.currentPeriodEndsAt > new Date())
  ) {
    return true;
  }
  const credits = await runAsSystem("read complimentary plan for top-up", () =>
    prisma.modelCreditAccount.findUnique({
      where: { organizationId },
      select: { byokFreeUntil: true },
    }),
  );
  if (credits?.byokFreeUntil && credits.byokFreeUntil > new Date()) return true;
  const usage = await hostedPlatformTokenUsage(prisma, organizationId);
  return usage.weeklyLimitTokens !== undefined && Boolean(usage.weeklyLimitTokens);
}

function resolvePlanTier(planId: string): "standard" | "pro" | "max" | "ultra" {
  if (planId === "pro" || planId === "max" || planId === "ultra") return planId;
  if (planId === "base") return "standard";
  return "pro";
}

export function resolvePlanPriceMinor(plan: SaasPlanSummary, interval: ByokInterval): number {
  const price =
    interval === "year"
      ? (plan.annualPriceMinor ?? plan.monthlyPriceMinor)
      : plan.monthlyPriceMinor;
  if (!price || price <= 0) {
    throw new ORPCError("BAD_REQUEST", { message: "Plan price is not configured" });
  }
  return price;
}

export async function runRefundPayment(
  provider: Pick<BillingProvider, "refundPayment">,
  input: { paymentId: string; amountMinor?: number; reason?: string; idempotencyKey: string },
) {
  if (!provider.refundPayment) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Refunds are not supported by the configured payment provider",
    });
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
      description: plan.kind === "subscription" ? `${plan.name} (${periodLabel})` : plan.name,
      customerEmail,
      successUrl,
      cancelUrl,
    });
  }
  if (!provider.createByokCheckout) throw new ORPCError("NOT_FOUND");
  const providerPlanId =
    interval === "year"
      ? (plan.providerPlanAnnualId ?? plan.providerPlanMonthlyId ?? undefined)
      : (plan.providerPlanMonthlyId ?? undefined);
  return provider.createByokCheckout({
    customerId,
    amountCents: plan.includedCreditCents > 0 ? plan.includedCreditCents : priceMinor,
    amountMinor: priceMinor,
    currency: plan.currency,
    interval,
    tier: resolvePlanTier(plan.id),
    providerPlanId,
    planId: plan.id,
    description: plan.name,
    successUrl,
    cancelUrl,
  });
}
