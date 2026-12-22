import { readConnectedProviderPrices } from "@rakazo/adapters";
import type {
  AdminRevenueSplit,
  AdminTokenRatesView,
  PlatformTokenRates,
  ProviderServiceView,
} from "@rakazo/contracts";
import {
  microsToCurrency,
  microsToPlatformTokens,
  usdToCurrencyRate,
  withPlatformFee,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  billingCurrency,
  currentPlatformTokenRates,
  platformServiceCosts,
  recordSecurityEvent,
  runAsSystem,
} from "@rakazo/db";

type RateVersion = PlatformTokenRates & { effectiveFrom: Date };

function comparablePrices(prices: PlatformTokenRates["providerPrices"]) {
  return JSON.stringify(prices ?? {}, (key, value) => (key === "checkedAt" ? undefined : value));
}

/** Saves a new rate version when connected provider prices changed, so earlier usage keeps its price. */
async function refreshProviderPrices(prisma: PrismaClient, current: RateVersion) {
  let prices: PlatformTokenRates["providerPrices"];
  try {
    prices = await readConnectedProviderPrices(prisma);
  } catch {
    return current;
  }
  const previous = current.providerPrices;
  if (prices && previous) {
    // A failed price-page read falls back to the published list; keep the last price read from the page.
    if (
      prices.computer &&
      prices.computer.fromPage === false &&
      previous.computer?.provider === prices.computer.provider &&
      previous.computer.fromPage
    ) {
      prices.computer = previous.computer;
    }
    prices.integrations = prices.integrations?.map((item) => {
      const earlier = previous.integrations?.find((entry) => entry.provider === item.provider);
      return item.fromPage === false && earlier?.fromPage ? earlier : item;
    });
  }
  if (comparablePrices(prices) === comparablePrices(current.providerPrices)) return current;
  const effectiveFrom = new Date();
  const { effectiveFrom: _previous, ...stored } = current;
  const next = { ...stored, providerPrices: prices };
  try {
    await runAsSystem("save provider prices for platform tokens", () =>
      prisma.platformTokenRate.create({
        data: {
          ...next,
          usdExchangeRates: next.usdExchangeRates ?? {},
          providerPrices: prices ?? {},
          manualPrices: next.manualPrices ?? {},
          platformFeePercent: next.platformFeePercent ?? 0,
          effectiveFrom,
        },
      }),
    );
  } catch {
    return current;
  }
  return { ...next, effectiveFrom };
}

function serviceViews(rate: PlatformTokenRates, currency: string): ProviderServiceView[] {
  const exchange = usdToCurrencyRate(currency, rate);
  const prices = rate.providerPrices ?? {};
  const manual = rate.manualPrices ?? {};
  const fee = rate.platformFeePercent ?? 0;
  const views: ProviderServiceView[] = [];
  const view = (
    item: Omit<ProviderServiceView, "price" | "tokens" | "manual">,
    micros: number | null,
    manualKey: string,
  ) => {
    const manualPrice = manual[manualKey];
    const used = micros ?? manualPrice ?? null;
    views.push({
      ...item,
      price: used === null ? null : microsToCurrency(used, exchange),
      tokens:
        used === null
          ? null
          : microsToPlatformTokens(withPlatformFee(used, fee), rate.microsPerToken),
      manual: micros === null && manualPrice !== undefined,
    });
  };

  const model = prices.model;
  if (model) {
    view(
      {
        key: "model:input",
        category: "model",
        name: model.label,
        unit: "1M input tokens",
        source: model.source,
        checkedAt: model.checkedAt,
      },
      model.inputMicrosPerMillion,
      "model:input",
    );
    view(
      {
        key: "model:output",
        category: "model",
        name: model.label,
        unit: "1M output tokens",
        source: model.source,
        checkedAt: model.checkedAt,
      },
      model.outputMicrosPerMillion,
      "model:output",
    );
  }
  const computer = prices.computer;
  if (computer) {
    view(
      {
        key: "computer",
        category: "computer",
        name: computer.label,
        unit: "1 hour",
        source: computer.source,
        checkedAt: computer.checkedAt,
      },
      computer.hourMicros,
      "computer",
    );
  }
  for (const integration of prices.integrations ?? []) {
    view(
      {
        key: `integration:${integration.provider}`,
        category: "integration",
        name: integration.label,
        unit: "1 tool call",
        source: integration.source,
        checkedAt: integration.checkedAt,
      },
      integration.microsPerCall,
      `integration:${integration.provider}`,
    );
  }
  for (const other of prices.other ?? []) {
    view(
      {
        key: other.key,
        category: other.category,
        name: other.label,
        unit: "recorded usage",
        source: "Recorded usage cost",
        checkedAt: null,
      },
      null,
      other.key,
    );
  }
  return views;
}

function view(rate: RateVersion, currency: string): AdminTokenRatesView {
  return {
    ...rate,
    effectiveFrom: rate.effectiveFrom.toISOString(),
    billingCurrency: currency,
    exchangeRate: usdToCurrencyRate(currency, rate),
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
    services: serviceViews(rate, currency),
  };
}

export async function getAdminTokenRates(prisma: PrismaClient): Promise<AdminTokenRatesView> {
  const [loaded, currency] = await Promise.all([
    currentPlatformTokenRates(prisma),
    billingCurrency(prisma),
  ]);
  const current = await refreshProviderPrices(prisma, loaded);
  return view(current, currency);
}

export async function updateAdminTokenRates(
  prisma: PrismaClient,
  actor: { userId: string; spaceId: string },
  input: PlatformTokenRates,
): Promise<AdminTokenRatesView> {
  const effectiveFrom = new Date();
  const [previous, currency] = await Promise.all([
    currentPlatformTokenRates(prisma),
    billingCurrency(prisma),
  ]);
  const saved: PlatformTokenRates = {
    ...input,
    usdExchangeRates: input.usdExchangeRates ?? previous.usdExchangeRates ?? {},
    platformFeePercent: input.platformFeePercent ?? previous.platformFeePercent ?? 0,
    providerPrices: input.providerPrices ?? previous.providerPrices ?? {},
    manualPrices: input.manualPrices ?? previous.manualPrices ?? {},
  };
  await runAsSystem("save platform token rates", () =>
    prisma.platformTokenRate.create({
      data: {
        ...saved,
        usdExchangeRates: saved.usdExchangeRates ?? {},
        providerPrices: saved.providerPrices ?? {},
        manualPrices: saved.manualPrices ?? {},
        platformFeePercent: saved.platformFeePercent ?? 0,
        effectiveFrom,
      },
    }),
  );
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: { action: "admin.tokenRates.update" },
  });
  return view({ ...saved, effectiveFrom }, currency);
}

export async function getAdminRevenueSplit(
  prisma: PrismaClient,
  days = 30,
): Promise<AdminRevenueSplit> {
  const now = new Date();
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const [currency, payments, costs, rate] = await Promise.all([
    billingCurrency(prisma),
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
  const matching = payments.filter((payment) => payment.currency.toLowerCase() === currency);
  const collectedMinor = matching.reduce((sum, payment) => sum + payment.amountMinor, 0);
  const refundedMinor = matching.reduce((sum, payment) => sum + payment.refundedMinor, 0);
  const netRevenueMinor = collectedMinor - refundedMinor;
  const paymentFeesMinor = Math.round((netRevenueMinor * rate.razorpayFeePercent) / 100);
  const toMinor = (amount: number) => Math.round(amount * 100);
  const serviceCostsMinor = {
    llm: toMinor(costs.inCurrency.llm),
    computer: toMinor(costs.inCurrency.computer),
    voice: toMinor(costs.inCurrency.voice),
    media: toMinor(costs.inCurrency.media),
    integrations: toMinor(costs.inCurrency.integrations),
  };
  const serviceCostMinor =
    serviceCostsMinor.llm +
    serviceCostsMinor.computer +
    serviceCostsMinor.voice +
    serviceCostsMinor.media +
    serviceCostsMinor.integrations;
  return {
    currency,
    collectedMinor,
    refundedMinor,
    netRevenueMinor,
    paymentFeesMinor,
    serviceCostsMinor,
    serviceCostMinor,
    platformFeeMinor: toMinor(costs.platformFeeInCurrency),
    platformFeePercent: rate.platformFeePercent ?? 0,
    marginMinor: netRevenueMinor - paymentFeesMinor - serviceCostMinor,
    usdToInr: rate.usdToInr,
    exchangeRate: usdToCurrencyRate(currency, rate),
    feePercent: rate.razorpayFeePercent,
  };
}
