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
});
export type PlatformTokenRates = z.infer<typeof PlatformTokenRatesSchema>;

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

export function microsToPlatformTokens(micros: number, microsPerToken: number): number {
  if (!Number.isFinite(micros) || microsPerToken <= 0) return 0;
  return micros / microsPerToken;
}

export function platformTokensToMicros(tokens: number, microsPerToken: number): bigint {
  return BigInt(Math.round(tokens * microsPerToken));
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
  }),
});
export type PlatformTokenBalance = z.infer<typeof PlatformTokenBalanceSchema>;

export const AdminTokenRatesViewSchema = PlatformTokenRatesSchema.extend({
  effectiveFrom: z.string(),
  preview: z.object({
    computerStandardHourTokens: z.number(),
    computerLargeHourTokens: z.number(),
    llmMillionInputTokens: z.number().nullable(),
    llmMillionOutputTokens: z.number().nullable(),
  }),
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
  }),
  serviceCostMinor: money,
  marginMinor: money,
  usdToInr: z.number(),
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
  }),
});
