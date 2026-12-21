import type { AdminRevenueSplit, AdminTokenRatesView, PlatformTokenRates } from "@rakazo/contracts";
import { microsToPlatformTokens } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  currentPlatformTokenRates,
  platformServiceCosts,
  recordSecurityEvent,
  runAsSystem,
} from "@rakazo/db";

function view(rate: PlatformTokenRates & { effectiveFrom: Date }): AdminTokenRatesView {
  return {
    ...rate,
    effectiveFrom: rate.effectiveFrom.toISOString(),
    preview: {
      computerStandardHourTokens: microsToPlatformTokens(
        rate.computerStandardHourMicros,
        rate.microsPerToken,
      ),
      computerLargeHourTokens: microsToPlatformTokens(
        rate.computerLargeHourMicros,
        rate.microsPerToken,
      ),
      llmMillionInputTokens:
        rate.llmInputMicrosPerMillion === null
          ? null
          : microsToPlatformTokens(rate.llmInputMicrosPerMillion, rate.microsPerToken),
      llmMillionOutputTokens:
        rate.llmOutputMicrosPerMillion === null
          ? null
          : microsToPlatformTokens(rate.llmOutputMicrosPerMillion, rate.microsPerToken),
    },
  };
}

export async function getAdminTokenRates(prisma: PrismaClient): Promise<AdminTokenRatesView> {
  const { effectiveFrom, ...rates } = await currentPlatformTokenRates(prisma);
  return view({ ...rates, effectiveFrom });
}

export async function updateAdminTokenRates(
  prisma: PrismaClient,
  actor: { userId: string; spaceId: string },
  input: PlatformTokenRates,
): Promise<AdminTokenRatesView> {
  const effectiveFrom = new Date();
  await runAsSystem("save platform token rates", () =>
    prisma.platformTokenRate.create({ data: { ...input, effectiveFrom } }),
  );
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: { action: "admin.tokenRates.update" },
  });
  return view({ ...input, effectiveFrom });
}

export async function getAdminRevenueSplit(
  prisma: PrismaClient,
  days = 30,
): Promise<AdminRevenueSplit> {
  const now = new Date();
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const [settings, payments, costs, rate] = await Promise.all([
    runAsSystem("read billing currency for revenue split", () =>
      prisma.deploymentSettings.findUnique({
        where: { id: "default" },
        select: { billingCurrency: true },
      }),
    ),
    runAsSystem("read payments for revenue split", () =>
      prisma.billingPaymentRecord.findMany({
        where: {
          createdAt: { gte: since },
          status: { in: ["captured", "partially_refunded", "refunded"] },
        },
        select: { amountMinor: true, refundedMinor: true, currency: true },
      }),
    ),
    platformServiceCosts(prisma, since, now),
    currentPlatformTokenRates(prisma, now),
  ]);
  const currency = (settings?.billingCurrency ?? "inr").toLowerCase();
  const matching = payments.filter((payment) => payment.currency.toLowerCase() === currency);
  const collectedMinor = matching.reduce((sum, payment) => sum + payment.amountMinor, 0);
  const refundedMinor = matching.reduce((sum, payment) => sum + payment.refundedMinor, 0);
  const netRevenueMinor = collectedMinor - refundedMinor;
  const paymentFeesMinor = Math.round((netRevenueMinor * rate.razorpayFeePercent) / 100);
  const toMinor = (usd: number) => {
    const major = currency === "usd" ? usd : currency === "inr" ? usd * rate.usdToInr : usd;
    return Math.round(major * 100);
  };
  const serviceCostsMinor = {
    llm: toMinor(costs.llm),
    computer: toMinor(costs.computer),
    voice: toMinor(costs.voice),
    media: toMinor(costs.media),
  };
  const serviceCostMinor =
    serviceCostsMinor.llm +
    serviceCostsMinor.computer +
    serviceCostsMinor.voice +
    serviceCostsMinor.media;
  return {
    currency,
    collectedMinor,
    refundedMinor,
    netRevenueMinor,
    paymentFeesMinor,
    serviceCostsMinor,
    serviceCostMinor,
    marginMinor: netRevenueMinor - paymentFeesMinor - serviceCostMinor,
    usdToInr: rate.usdToInr,
    feePercent: rate.razorpayFeePercent,
  };
}
