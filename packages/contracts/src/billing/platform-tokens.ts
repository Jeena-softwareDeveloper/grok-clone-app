import * as z from "zod";

/** 1,000 platform tokens represent one US dollar of service cost. */
const DEFAULT_MICROS_PER_PLATFORM_TOKEN = 1_000;

export const PlatformTokenRatesSchema = z.object({
  microsPerToken: z.number().int().positive().max(1_000_000_000),
  computerSmallHourMicros: z.number().int().nonnegative().max(1_000_000_000),
  computerStandardHourMicros: z.number().int().nonnegative().max(1_000_000_000),
  computerLargeHourMicros: z.number().int().nonnegative().max(1_000_000_000),
  computerXlargeHourMicros: z.number().int().nonnegative().max(1_000_000_000),
  llmInputMicrosPerMillion: z.number().int().nonnegative().max(1_000_000_000).nullable(),
  llmOutputMicrosPerMillion: z.number().int().nonnegative().max(1_000_000_000).nullable(),
  voiceMultiplier: z.number().nonnegative().max(100),
  mediaMultiplier: z.number().nonnegative().max(100),
  searchMultiplier: z.number().nonnegative().max(100),
  razorpayFeePercent: z.number().min(0).max(100),
  usdToInr: z.number().positive().max(10_000),
  /** Units of each billing currency per US dollar. INR uses usdToInr so earlier releases stay consistent. */
  usdExchangeRates: z.record(z.string(), z.number().positive().max(10_000_000)).optional(),
  /** Extra percentage added to provider cost when customer platform tokens are deducted. */
  platformFeePercent: z.number().min(0).max(1000).optional(),
  /** Provider prices captured for this version, in micro-dollars. */
  providerPrices: z
    .object({
      model: z
        .object({
          provider: z.string(),
          id: z.string(),
          label: z.string(),
          inputMicrosPerMillion: z.number().nonnegative().nullable(),
          outputMicrosPerMillion: z.number().nonnegative().nullable(),
          cacheReadMicrosPerMillion: z.number().nonnegative().nullable().optional(),
          source: z.string(),
          checkedAt: z.string(),
        })
        .nullable()
        .optional(),
      computer: z
        .object({
          provider: z.string(),
          label: z.string(),
          hourMicros: z.number().nonnegative().nullable(),
          source: z.string().nullable(),
          checkedAt: z.string().nullable(),
          /** True when the price was read from the provider's pricing page. */
          fromPage: z.boolean().optional(),
        })
        .nullable()
        .optional(),
      integrations: z
        .array(
          z.object({
            provider: z.string(),
            label: z.string(),
            microsPerCall: z.number().nonnegative().nullable(),
            source: z.string().nullable(),
            checkedAt: z.string().nullable(),
            fromPage: z.boolean().optional(),
            /** Text in a recorded tool effect that identifies calls to this integration. */
            usageMatch: z.string().optional(),
            /** Recorded tool effects containing these texts are not charged. */
            freeUsage: z.array(z.string()).optional(),
          }),
        )
        .optional(),
      other: z
        .array(
          z.object({
            key: z.string(),
            category: z.enum(["voice", "media", "search"]),
            label: z.string(),
          }),
        )
        .optional(),
    })
    .optional(),
  /** Manual prices in micro-dollars, keyed by service, used when the provider price is unavailable. */
  manualPrices: z.record(z.string(), z.number().nonnegative()).optional(),
});
export type PlatformTokenRates = z.infer<typeof PlatformTokenRatesSchema>;

/** Starting rates for currencies the admin can select. The admin can change them. */
const DEFAULT_USD_EXCHANGE_RATES: Readonly<Record<string, number>> = {
  usd: 1,
  inr: 85,
  eur: 0.92,
};

/** Units of the billing currency that equal one US dollar. */
export function usdToCurrencyRate(
  currency: string,
  rate: Pick<PlatformTokenRates, "usdToInr" | "usdExchangeRates">,
): number {
  const code = currency.trim().toLowerCase() || "inr";
  if (code === "usd") return 1;
  if (code === "inr") return rate.usdToInr > 0 ? rate.usdToInr : DEFAULT_USD_EXCHANGE_RATES.inr!;
  const configured = rate.usdExchangeRates?.[code];
  if (configured !== undefined && configured > 0) return configured;
  return DEFAULT_USD_EXCHANGE_RATES[code] ?? 1;
}

/** Converts micro-dollars into major units of the billing currency. */
export function microsToCurrency(micros: number, exchangeRate: number): number {
  return (micros / 1_000_000) * exchangeRate;
}

/** Converts major units of the billing currency into micro-dollars. */
export function currencyToMicros(amount: number, exchangeRate: number): number {
  if (!(exchangeRate > 0)) return 0;
  return Math.round((amount / exchangeRate) * 1_000_000);
}

export const DEFAULT_PLATFORM_TOKEN_RATES: PlatformTokenRates = {
  microsPerToken: DEFAULT_MICROS_PER_PLATFORM_TOKEN,
  computerSmallHourMicros: 25_000,
  computerStandardHourMicros: 50_000,
  computerLargeHourMicros: 100_000,
  computerXlargeHourMicros: 200_000,
  llmInputMicrosPerMillion: null,
  llmOutputMicrosPerMillion: null,
  voiceMultiplier: 1,
  mediaMultiplier: 1,
  searchMultiplier: 1,
  razorpayFeePercent: 2,
  usdToInr: 85,
};

/** Customer charge for a provider cost after the platform fee. */
export function withPlatformFee(micros: number, platformFeePercent: number | undefined): number {
  const fee = platformFeePercent ?? 0;
  return micros * (1 + Math.max(0, fee) / 100);
}

const ProviderServiceViewSchema = z.object({
  key: z.string(),
  category: z.enum(["model", "computer", "integration", "voice", "media", "search"]),
  name: z.string(),
  /** What the price is charged per, for example "1M input tokens" or "1 hour". */
  unit: z.string(),
  /** Provider price in major units of the billing currency. Null when unavailable. */
  price: z.number().nullable(),
  /** Platform tokens deducted for one unit, including the platform fee. */
  tokens: z.number().nullable(),
  source: z.string().nullable(),
  checkedAt: z.string().nullable(),
  manual: z.boolean(),
});
export type ProviderServiceView = z.infer<typeof ProviderServiceViewSchema>;

export function microsToPlatformTokens(micros: number, microsPerToken: number): number {
  if (!Number.isFinite(micros) || microsPerToken <= 0) return 0;
  return micros / microsPerToken;
}

export function platformTokensToMicros(tokens: number, microsPerToken: number): bigint {
  return BigInt(Math.round(tokens * microsPerToken));
}

/** Smallest historical/reconciled Razorpay INR charge, in minor units. */
export const TOP_UP_MIN_MINOR = 100;
/** Upper bound for one extra-credit recharge, in minor units. */
export const TOP_UP_MAX_MINOR = 10_000_000;

/** Fixed extra-credit recharge presets per billing currency, in minor units (minimum first). */
export const HOSTED_TOP_UP_PRESETS_MINOR = {
  inr: [29_900, 59_900, 99_900, 199_900],
  usd: [500, 1_000, 2_500, 5_000],
} as const;

export function topUpPresetAmounts(currency: string): readonly number[] {
  return currency.toLowerCase() === "inr"
    ? HOSTED_TOP_UP_PRESETS_MINOR.inr
    : HOSTED_TOP_UP_PRESETS_MINOR.usd;
}

export function topUpMinMinor(currency: string): number {
  return topUpPresetAmounts(currency)[0]!;
}

/** Tokens granted for a recharge after the payment fee, using the rates in effect then. */
export function quoteTopUpTokens(
  amountMinor: number,
  currency: string,
  rates: Pick<
    PlatformTokenRates,
    "microsPerToken" | "usdToInr" | "usdExchangeRates" | "razorpayFeePercent"
  >,
): number {
  if (
    !Number.isInteger(amountMinor) ||
    amountMinor < TOP_UP_MIN_MINOR ||
    amountMinor > TOP_UP_MAX_MINOR
  )
    return 0;
  const fee = Math.min(100, Math.max(0, rates.razorpayFeePercent ?? 0));
  const netMajor = (amountMinor / 100) * (1 - fee / 100);
  const micros = currencyToMicros(netMajor, usdToCurrencyRate(currency, rates));
  return Math.floor(microsToPlatformTokens(micros, rates.microsPerToken));
}

/** Weekly plan tokens are the monthly included tokens divided by 4. */
export function weeklyPlanTokens(monthlyTokens: number): number {
  if (!Number.isFinite(monthlyTokens) || monthlyTokens <= 0) return 0;
  return Math.floor(monthlyTokens / 4);
}

/** Four weeks that add up to the monthly tokens; the last week keeps the remainder. */
export function planWeekTokenAmounts(monthlyTokens: number): [number, number, number, number] {
  const week = weeklyPlanTokens(monthlyTokens);
  const monthly = Number.isFinite(monthlyTokens) && monthlyTokens > 0 ? monthlyTokens : 0;
  return [week, week, week, monthly - week * 3];
}

/** How much of a limit is already used, from 0 to 100. */
export function limitUsedPercent(remaining: number, limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 100;
  const left = Number.isFinite(remaining) ? Math.min(limit, Math.max(0, remaining)) : 0;
  return ((limit - left) / limit) * 100;
}

/** The percent still left, rounded for the screen. */
export function limitLeftPercent(usedPercent: number | undefined): number {
  if (usedPercent === undefined || !Number.isFinite(usedPercent)) return 0;
  return Math.min(100, Math.max(0, Math.round(100 - usedPercent)));
}

export const PlatformTokenBalanceSchema = z.object({
  remainingTokens: z.number(),
  usedTokens: z.number().nonnegative(),
  grantedTokens: z.number(),
  usedByService: z.object({
    llm: z.number().nonnegative(),
    computer: z.number().nonnegative(),
    voice: z.number().nonnegative(),
    media: z.number().nonnegative(),
    integrations: z.number().nonnegative().optional(),
  }),
  weeklyLimitTokens: z.number().nonnegative().optional(),
  monthlyLimitTokens: z.number().nonnegative().optional(),
  weekRemainingTokens: z.number().nonnegative().optional(),
  weekResetsAt: z.string().optional(),
  monthResetsAt: z.string().optional(),
  weekUsedPercent: z.number().min(0).max(100).optional(),
  monthUsedPercent: z.number().min(0).max(100).optional(),
  topUpTokens: z.number().nonnegative().optional(),
});
export type PlatformTokenBalance = z.infer<typeof PlatformTokenBalanceSchema>;

export const AdminTokenRatesViewSchema = PlatformTokenRatesSchema.extend({
  effectiveFrom: z.string(),
  /** Deployment billing currency, which follows the configured country. */
  billingCurrency: z.string().optional(),
  /** Units of the billing currency per US dollar. */
  exchangeRate: z.number().optional(),
  preview: z.object({
    computerStandardHourTokens: z.number(),
    computerLargeHourTokens: z.number(),
    llmMillionInputTokens: z.number().nullable(),
    llmMillionOutputTokens: z.number().nullable(),
  }),
  /** Connected services and the provider prices used to calculate platform tokens. */
  services: z.array(ProviderServiceViewSchema).optional(),
});
export type AdminTokenRatesView = z.infer<typeof AdminTokenRatesViewSchema>;

const money = z.number();

export const AdminRevenueSplitSchema = z.object({
  currency: z.string(),
  collectedMinor: z.number().int(),
  refundedMinor: z.number().int(),
  netRevenueMinor: z.number().int(),
  paymentFeesMinor: z.number().int(),
  serviceCostsMinor: z.object({
    llm: money,
    computer: money,
    voice: money,
    media: money,
    integrations: money.optional(),
  }),
  serviceCostMinor: money,
  /** Platform fee included in customer token charges, separate from provider cost. */
  platformFeeMinor: money.optional(),
  platformFeePercent: z.number().optional(),
  marginMinor: money,
  usdToInr: z.number(),
  /** Units of `currency` per US dollar. */
  exchangeRate: z.number().optional(),
  feePercent: z.number(),
});
export type AdminRevenueSplit = z.infer<typeof AdminRevenueSplitSchema>;

export const AdminCustomerTokenUsageSchema = z.object({
  grantedTokens: z.number(),
  usedTokens: z.number(),
  remainingTokens: z.number(),
  paidMinor: z.number().int(),
  serviceCostUsd: z.object({
    llm: z.number(),
    computer: z.number(),
    voice: z.number(),
    media: z.number(),
    integrations: z.number().optional(),
  }),
  /** Service costs in minor units of `currency`, converted with the exchange rate in effect when each cost was recorded. */
  currency: z.string().optional(),
  serviceCostMinor: z
    .object({
      llm: z.number(),
      computer: z.number(),
      voice: z.number(),
      media: z.number(),
      integrations: z.number().optional(),
    })
    .optional(),
  platformFeeMinor: z.number().optional(),
});
