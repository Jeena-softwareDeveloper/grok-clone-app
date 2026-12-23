import type { PlatformTokenBalance, PlatformTokenRates } from "@rakazo/contracts";
import {
  DEFAULT_PLATFORM_TOKEN_RATES,
  PlatformTokenRatesSchema,
  usdToCurrencyRate,
  withPlatformFee,
} from "@rakazo/contracts";
import * as z from "zod";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { readJsonColumn } from "../database/json-column.js";
import { runAsSystem } from "../database/row-security.js";

const ExchangeRatesSchema = z.record(z.string(), z.number().positive());
const ProviderPricesSchema = PlatformTokenRatesSchema.shape.providerPrices.unwrap();
const ManualPricesSchema = z.record(z.string(), z.number().nonnegative());

function feeFactor(rate: PlatformTokenRates) {
  return withPlatformFee(1, rate.platformFeePercent);
}

/** Hourly computer cost from the connected provider price, or the earlier size rates. */
function providerComputerHourMicros(rate: PlatformTokenRates, size: string | null) {
  const manual = rate.manualPrices?.computer;
  const providerPrice = rate.providerPrices?.computer?.hourMicros;
  if (providerPrice !== null && providerPrice !== undefined) return providerPrice;
  if (manual !== undefined && rate.providerPrices?.computer) return manual;
  return computerHourMicros(rate, size);
}

type IntegrationPrice = NonNullable<
  NonNullable<PlatformTokenRates["providerPrices"]>["integrations"]
>[number];

function integrationPriceMicros(rate: PlatformTokenRates, integration: IntegrationPrice) {
  if (integration.microsPerCall !== null) return integration.microsPerCall;
  return rate.manualPrices?.[`integration:${integration.provider}`] ?? null;
}

function integrationFor(rate: PlatformTokenRates, kind: string) {
  return rate.providerPrices?.integrations?.find((item) => {
    const match = item.usageMatch ?? item.provider;
    if (!kind.toLowerCase().includes(match.toLowerCase())) return false;
    return !(item.freeUsage ?? []).some((free) => kind.toLowerCase().includes(free.toLowerCase()));
  });
}

export async function billingCurrency(prisma: Pick<PrismaClient, "deploymentSettings">) {
  if (typeof prisma.deploymentSettings?.findUnique !== "function") return "inr";
  const settings = await runAsSystem("read billing currency", () =>
    prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { billingCurrency: true },
    }),
  );
  return (settings?.billingCurrency ?? "inr").trim().toLowerCase() || "inr";
}

export type PlatformTokenRateVersion = PlatformTokenRates & { effectiveFrom: Date };

type TokenPrisma = PrismaClient;

export function rateAt(
  versions: readonly PlatformTokenRateVersion[],
  at: Date,
): PlatformTokenRateVersion {
  let chosen: PlatformTokenRateVersion | undefined;
  for (const version of versions) {
    if (version.effectiveFrom <= at && (!chosen || version.effectiveFrom >= chosen.effectiveFrom))
      chosen = version;
  }
  return (
    chosen ??
    versions[0] ?? {
      ...DEFAULT_PLATFORM_TOKEN_RATES,
      effectiveFrom: new Date(0),
    }
  );
}

export async function loadPlatformTokenRates(
  prisma: TokenPrisma,
): Promise<PlatformTokenRateVersion[]> {
  if (typeof prisma.platformTokenRate?.findMany !== "function") {
    return [{ ...DEFAULT_PLATFORM_TOKEN_RATES, effectiveFrom: new Date(0) }];
  }
  const rows = await runAsSystem("read platform token rates", () =>
    prisma.platformTokenRate.findMany({ orderBy: { effectiveFrom: "asc" } }),
  );
  if (rows.length === 0) {
    return [{ ...DEFAULT_PLATFORM_TOKEN_RATES, effectiveFrom: new Date(0) }];
  }
  return rows.map((row) => ({
    effectiveFrom: row.effectiveFrom,
    microsPerToken: row.microsPerToken,
    computerSmallHourMicros: row.computerSmallHourMicros,
    computerStandardHourMicros: row.computerStandardHourMicros,
    computerLargeHourMicros: row.computerLargeHourMicros,
    computerXlargeHourMicros: row.computerXlargeHourMicros,
    llmInputMicrosPerMillion: row.llmInputMicrosPerMillion,
    llmOutputMicrosPerMillion: row.llmOutputMicrosPerMillion,
    voiceMultiplier: row.voiceMultiplier,
    mediaMultiplier: row.mediaMultiplier,
    searchMultiplier: row.searchMultiplier,
    razorpayFeePercent: row.razorpayFeePercent,
    usdToInr: row.usdToInr,
    usdExchangeRates: readJsonColumn(
      ExchangeRatesSchema,
      row.usdExchangeRates ?? {},
      { table: "platform_token_rates", column: "usdExchangeRates", id: row.id },
      { fallback: {} },
    ),
    platformFeePercent: row.platformFeePercent ?? 0,
    providerPrices: readJsonColumn(
      ProviderPricesSchema,
      row.providerPrices ?? {},
      { table: "platform_token_rates", column: "providerPrices", id: row.id },
      { fallback: {} },
    ),
    manualPrices: readJsonColumn(
      ManualPricesSchema,
      row.manualPrices ?? {},
      { table: "platform_token_rates", column: "manualPrices", id: row.id },
      { fallback: {} },
    ),
  }));
}

export async function currentPlatformTokenRates(prisma: TokenPrisma, now = new Date()) {
  return rateAt(await loadPlatformTokenRates(prisma), now);
}

export async function isHostedSaas(prisma: Pick<PrismaClient, "deploymentSettings">) {
  if (typeof prisma.deploymentSettings?.findUnique !== "function") return false;
  const settings = await runAsSystem("read SaaS mode for platform tokens", () =>
    prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { saasMode: true },
    }),
  );
  return settings?.saasMode === "hosted_only";
}

function computerHourMicros(rate: PlatformTokenRates, size: string | null) {
  if (size === "small") return rate.computerSmallHourMicros;
  if (size === "large") return rate.computerLargeHourMicros;
  if (size === "xlarge") return rate.computerXlargeHourMicros;
  return rate.computerStandardHourMicros;
}

type ComputerRunRow = {
  kind: string;
  size: string | null;
  ownConnection: boolean;
  startedAt: Date;
  endedAt: Date | null;
};

/** Host computers and computers on the owner's own provider account do not spend platform tokens. */
function computerBills(run: ComputerRunRow) {
  return !run.ownConnection && run.kind !== "host" && run.kind !== "local";
}

/**
 * Computer cost split at each rate change, so a later rate never reprices time already used.
 */
export function computerRunCost(
  run: ComputerRunRow,
  versions: readonly PlatformTokenRateVersion[],
  now: Date,
  currency = "usd",
): {
  micros: number;
  tokens: number;
  currencyAmount: number;
  chargedMicros: number;
  feeCurrency: number;
} {
  if (!computerBills(run))
    return { micros: 0, tokens: 0, currencyAmount: 0, chargedMicros: 0, feeCurrency: 0 };
  const end = run.endedAt && run.endedAt < now ? run.endedAt : now;
  if (end <= run.startedAt)
    return { micros: 0, tokens: 0, currencyAmount: 0, chargedMicros: 0, feeCurrency: 0 };
  const boundaries = [
    run.startedAt,
    ...versions
      .map((version) => version.effectiveFrom)
      .filter((at) => at > run.startedAt && at < end),
    end,
  ].sort((a, b) => a.getTime() - b.getTime());
  let micros = 0;
  let tokens = 0;
  let currencyAmount = 0;
  let chargedMicros = 0;
  let feeCurrency = 0;
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const from = boundaries[index]!;
    const to = boundaries[index + 1]!;
    const rate = rateAt(versions, from);
    const hours = (to.getTime() - from.getTime()) / 3_600_000;
    const part = hours * providerComputerHourMicros(rate, run.size);
    micros += part;
    tokens += (part * feeFactor(rate)) / rate.microsPerToken;
    chargedMicros += part * feeFactor(rate);
    currencyAmount += (part / 1_000_000) * usdToCurrencyRate(currency, rate);
    feeCurrency +=
      ((part * feeFactor(rate) - part) / 1_000_000) * usdToCurrencyRate(currency, rate);
  }
  return { micros, tokens, currencyAmount, chargedMicros, feeCurrency };
}

async function computerRuns(prisma: TokenPrisma, organizationId?: string, since?: Date) {
  if (typeof prisma.$queryRaw !== "function") return [];
  return runAsSystem("read computer runs for platform tokens", () =>
    prisma.$queryRaw<Array<ComputerRunRow & { organizationId: string | null }>>(Prisma.sql`
      SELECT r."kind", r."size", r."ownConnection", r."startedAt", r."endedAt", s."organizationId"
      FROM "computer_runs" AS r
      JOIN "spaces" AS s ON s."id" = r."spaceId"
      WHERE (${organizationId ?? null}::text IS NULL OR s."organizationId" = ${organizationId ?? null})
        AND (${since ?? null}::timestamp IS NULL OR r."endedAt" IS NULL OR r."endedAt" > ${since ?? null}::timestamp)
    `),
  );
}

function tokensFor(micros: number, versions: readonly PlatformTokenRateVersion[], at: Date) {
  const rate = rateAt(versions, at);
  return (micros * feeFactor(rate)) / rate.microsPerToken;
}

/** Platform tokens charged for one model call, using the same rate rules as the hosted balance. */
export function modelUsagePlatformTokens(
  usage: {
    inputTokens: number | null;
    outputTokens: number | null;
    costUsd: number | null;
    operationKind?: string | null;
  },
  versions: readonly PlatformTokenRateVersion[],
  at: Date,
) {
  const rate = rateAt(versions, at);
  let charged = Math.max(0, (usage.costUsd ?? 0) * 1_000_000);
  if (rate.llmInputMicrosPerMillion !== null || rate.llmOutputMicrosPerMillion !== null) {
    const input = usage.inputTokens ?? 0;
    const output = usage.outputTokens ?? 0;
    if (input + output > 0) {
      const inputCost =
        rate.llmInputMicrosPerMillion === null
          ? null
          : (input / 1_000_000) * rate.llmInputMicrosPerMillion;
      const outputCost =
        rate.llmOutputMicrosPerMillion === null
          ? null
          : (output / 1_000_000) * rate.llmOutputMicrosPerMillion;
      if (
        (inputCost !== null || input === 0) &&
        (outputCost !== null || output === 0) &&
        (inputCost !== null || outputCost !== null)
      )
        charged = (inputCost ?? 0) + (outputCost ?? 0);
    }
  }
  if (usage.operationKind === "search") charged *= rate.searchMultiplier;
  return (charged * feeFactor(rate)) / rate.microsPerToken;
}

export function speechUsagePlatformTokens(
  accountedMicros: number,
  versions: readonly PlatformTokenRateVersion[],
  at: Date,
) {
  const rate = rateAt(versions, at);
  return tokensFor(accountedMicros * rate.voiceMultiplier, versions, at);
}

export function mediaUsagePlatformTokens(
  amountMicros: number,
  versions: readonly PlatformTokenRateVersion[],
  at: Date,
) {
  const rate = rateAt(versions, at);
  return tokensFor(amountMicros * rate.mediaMultiplier, versions, at);
}

type IntegrationEffectRow = {
  organizationId: string | null;
  createdAt: Date;
  kind: string;
  batchActions: unknown;
};

/** Completed integration tool executions for the integrations that have a price. */
async function integrationEffects(
  prisma: TokenPrisma,
  versions: readonly PlatformTokenRateVersion[],
  organizationId?: string,
  since?: Date,
) {
  if (typeof prisma.$queryRaw !== "function") return [];
  const matches = [
    ...new Set(
      versions.flatMap((version) =>
        (version.providerPrices?.integrations ?? []).map((item) =>
          (item.usageMatch ?? item.provider).toLowerCase(),
        ),
      ),
    ),
  ];
  if (matches.length === 0) return [];
  const kindMatches = Prisma.join(
    matches.map((match) => Prisma.sql`LOWER(e."kind") LIKE ${`%${match}%`}`),
    " OR ",
  );
  try {
    return await runAsSystem("read integration usage for platform tokens", () =>
      prisma.$queryRaw<IntegrationEffectRow[]>(Prisma.sql`
        SELECT s."organizationId", e."createdAt", e."kind", e."batchActions"
        FROM "external_effects" AS e
        JOIN "spaces" AS s ON s."id" = e."spaceId"
        WHERE e."status" = 'completed'
          AND (${kindMatches})
          AND (${organizationId ?? null}::text IS NULL OR s."organizationId" = ${organizationId ?? null})
          AND (${since ?? null}::timestamp IS NULL OR e."createdAt" >= ${since ?? null}::timestamp)
      `),
    );
  } catch {
    return [];
  }
}

function integrationCalls(effect: IntegrationEffectRow) {
  if (/MULTI_EXECUTE_TOOL/i.test(effect.kind) && Array.isArray(effect.batchActions)) {
    return Math.max(1, effect.batchActions.length);
  }
  return 1;
}

function integrationCost(
  effects: readonly IntegrationEffectRow[],
  versions: readonly PlatformTokenRateVersion[],
  currency: string,
) {
  let micros = 0;
  let tokens = 0;
  let currencyAmount = 0;
  let chargedMicros = 0;
  let feeCurrency = 0;
  for (const effect of effects) {
    const rate = rateAt(versions, effect.createdAt);
    const integration = integrationFor(rate, effect.kind);
    if (!integration) continue;
    const price = integrationPriceMicros(rate, integration);
    if (price === null) continue;
    const part = price * integrationCalls(effect);
    micros += part;
    chargedMicros += part * feeFactor(rate);
    tokens += (part * feeFactor(rate)) / rate.microsPerToken;
    currencyAmount += (part / 1_000_000) * usdToCurrencyRate(currency, rate);
    feeCurrency +=
      ((part * feeFactor(rate) - part) / 1_000_000) * usdToCurrencyRate(currency, rate);
  }
  return { micros, tokens, currencyAmount, chargedMicros, feeCurrency };
}

type PlatformTokenUsage = PlatformTokenBalance & {
  remainingMicros: number;
  costUsd: { llm: number; computer: number; voice: number; media: number };
  currency: string;
  /** Service costs in major units of the billing currency, using the exchange rate in effect at each usage. */
  costInCurrency: {
    llm: number;
    computer: number;
    voice: number;
    media: number;
    integrations: number;
  };
  /** Platform fee added to provider costs, in major units of the billing currency. */
  platformFeeInCurrency: number;
};

/**
 * One balance for hosted SaaS. LLM spend is already in the credit ledger. Computer time,
 * speech and media are subtracted from that same balance.
 */
async function platformTokenUsage(
  prisma: TokenPrisma,
  organizationId: string,
  now = new Date(),
): Promise<PlatformTokenUsage> {
  const [versions, currency] = await Promise.all([
    loadPlatformTokenRates(prisma),
    billingCurrency(prisma),
  ]);
  const [account, entries, runs, integrationRows, speech, media, llmUsage] = await Promise.all([
    runAsSystem("read credit balance for platform tokens", () =>
      typeof prisma.modelCreditAccount?.findUnique === "function"
        ? prisma.modelCreditAccount.findUnique({
            where: { organizationId },
            select: { balanceMicros: true },
          })
        : null,
    ),
    runAsSystem("read credit entries for platform tokens", () =>
      typeof prisma.modelCreditEntry?.findMany !== "function"
        ? []
        : prisma.modelCreditEntry.findMany({
            where: { organizationId },
            select: {
              source: true,
              amountMicros: true,
              createdAt: true,
              callId: true,
              usage: true,
            },
          }),
    ),
    computerRuns(prisma, organizationId),
    integrationEffects(prisma, versions, organizationId),
    runAsSystem("read speech costs for platform tokens", () =>
      typeof prisma.speechCost?.findMany === "function"
        ? prisma.speechCost.findMany({
            where: { organizationId },
            select: { accountedMicros: true, createdAt: true },
          })
        : [],
    ),
    runAsSystem("read media charges for platform tokens", () =>
      typeof prisma.mediaCharge?.findMany === "function"
        ? prisma.mediaCharge.findMany({
            where: { organizationId },
            select: { amountMicros: true, createdAt: true },
          })
        : [],
    ),
    runAsSystem("read model usage for platform token rates", () =>
      typeof prisma.$queryRaw !== "function"
        ? []
        : prisma.$queryRaw<
            Array<{
              callId: string | null;
              inputTokens: number | null;
              outputTokens: number | null;
              createdAt: Date;
              operationKind: string;
            }>
          >(Prisma.sql`
        SELECT u."callId", u."inputTokens", u."outputTokens", u."createdAt", u."operationKind"
        FROM usage_records u
        JOIN spaces s ON s.id = u."spaceId"
        WHERE s."organizationId" = ${organizationId}
      `),
    ),
  ]);

  const usageByCall = new Map(
    llmUsage.filter((row) => row.callId).map((row) => [row.callId as string, row]),
  );

  let ledgerTokens = 0;
  let grantedTokens = 0;
  let llmTokens = 0;
  let llmMicros = 0;
  let llmCurrency = 0;
  let llmAdjustmentMicros = 0;
  let feeCurrency = 0;
  for (const entry of entries) {
    const amount = Number(entry.amountMicros);
    const rate = rateAt(versions, entry.createdAt);
    if (amount >= 0) {
      ledgerTokens += amount / rate.microsPerToken;
      grantedTokens += amount / rate.microsPerToken;
      continue;
    }
    if (!entry.callId) {
      ledgerTokens += amount / rate.microsPerToken;
      continue;
    }
    let charged = -amount;
    const usage = entry.callId ? usageByCall.get(entry.callId) : undefined;
    if (
      usage &&
      (rate.llmInputMicrosPerMillion !== null || rate.llmOutputMicrosPerMillion !== null)
    ) {
      const input = usage.inputTokens ?? 0;
      const output = usage.outputTokens ?? 0;
      if (input + output > 0) {
        const inputCost =
          rate.llmInputMicrosPerMillion === null
            ? null
            : (input / 1_000_000) * rate.llmInputMicrosPerMillion;
        const outputCost =
          rate.llmOutputMicrosPerMillion === null
            ? null
            : (output / 1_000_000) * rate.llmOutputMicrosPerMillion;
        if (inputCost !== null || outputCost !== null) {
          // A price left unset keeps that side's recorded share unavailable, so use override only when both sides are set or the unset side has no tokens.
          if ((inputCost !== null || input === 0) && (outputCost !== null || output === 0)) {
            charged = (inputCost ?? 0) + (outputCost ?? 0);
          }
        }
      }
    }
    if (usage?.operationKind === "search") charged *= rate.searchMultiplier;
    const customerCharge = charged * feeFactor(rate);
    llmAdjustmentMicros += customerCharge - -amount;
    feeCurrency += ((customerCharge - charged) / 1_000_000) * usdToCurrencyRate(currency, rate);
    llmMicros += charged;
    llmCurrency += (charged / 1_000_000) * usdToCurrencyRate(currency, rate);
    const tokens = customerCharge / rate.microsPerToken;
    llmTokens += tokens;
    ledgerTokens -= tokens;
  }

  let computerMicros = 0;
  let computerTokens = 0;
  let computerCurrency = 0;
  let computerChargedMicros = 0;
  for (const run of runs) {
    const cost = computerRunCost(run, versions, now, currency);
    computerMicros += cost.micros;
    computerTokens += cost.tokens;
    computerCurrency += cost.currencyAmount;
    computerChargedMicros += cost.chargedMicros;
    feeCurrency += cost.feeCurrency ?? 0;
  }
  const integrations = integrationCost(integrationRows, versions, currency);

  let voiceMicros = 0;
  let voiceTokens = 0;
  let voiceCurrency = 0;
  let voiceChargedMicros = 0;
  for (const row of speech) {
    const rate = rateAt(versions, row.createdAt);
    const micros = Number(row.accountedMicros) * rate.voiceMultiplier;
    voiceMicros += micros;
    voiceChargedMicros += micros * feeFactor(rate);
    feeCurrency +=
      ((micros * feeFactor(rate) - micros) / 1_000_000) * usdToCurrencyRate(currency, rate);
    voiceCurrency += (micros / 1_000_000) * usdToCurrencyRate(currency, rate);
    voiceTokens += tokensFor(micros, versions, row.createdAt);
  }

  let mediaMicros = 0;
  let mediaTokens = 0;
  let mediaCurrency = 0;
  let mediaChargedMicros = 0;
  for (const row of media) {
    const rate = rateAt(versions, row.createdAt);
    const micros = row.amountMicros * rate.mediaMultiplier;
    mediaMicros += micros;
    mediaChargedMicros += micros * feeFactor(rate);
    feeCurrency +=
      ((micros * feeFactor(rate) - micros) / 1_000_000) * usdToCurrencyRate(currency, rate);
    mediaCurrency += (micros / 1_000_000) * usdToCurrencyRate(currency, rate);
    mediaTokens += tokensFor(micros, versions, row.createdAt);
  }
  feeCurrency += integrations.feeCurrency;

  const balanceMicros = Number(account?.balanceMicros ?? 0n);
  // Ledger entries and the account can differ after expiry; the account is the spendable credit.
  const creditMicros = balanceMicros - llmAdjustmentMicros;
  // External usage is withheld with the platform fee, so admission stops when charged tokens run out.
  const remainingMicros =
    creditMicros -
    computerChargedMicros -
    voiceChargedMicros -
    mediaChargedMicros -
    integrations.chargedMicros;
  const remainingTokens =
    ledgerTokens - computerTokens - voiceTokens - mediaTokens - integrations.tokens;
  const usedTokens = llmTokens + computerTokens + voiceTokens + mediaTokens + integrations.tokens;

  const { planTokenBalance } = await import("./plan-token-unlock.js");
  const limits = await planTokenBalance(prisma, organizationId, remainingTokens, now);
  return {
    remainingTokens,
    usedTokens,
    grantedTokens,
    usedByService: {
      llm: llmTokens,
      computer: computerTokens,
      voice: voiceTokens,
      media: mediaTokens,
      integrations: integrations.tokens,
    },
    ...limits,
    remainingMicros,
    costUsd: {
      llm: llmMicros / 1_000_000,
      computer: computerMicros / 1_000_000,
      voice: voiceMicros / 1_000_000,
      media: mediaMicros / 1_000_000,
    },
    currency,
    platformFeeInCurrency: feeCurrency,
    costInCurrency: {
      integrations: integrations.currencyAmount,
      llm: llmCurrency,
      computer: computerCurrency,
      voice: voiceCurrency,
      media: mediaCurrency,
    },
  };
}

/** Micro-dollars of computer, speech and media usage that the credit ledger has not deducted. */
export async function externalPlatformUsageMicros(
  prisma: TokenPrisma,
  organizationId: string,
  now = new Date(),
): Promise<number> {
  if (!(await isHostedSaas(prisma))) return 0;
  const usage = await platformTokenUsage(prisma, organizationId, now);
  const account = await runAsSystem("read credit balance for platform token holds", () =>
    prisma.modelCreditAccount.findUnique({
      where: { organizationId },
      select: { balanceMicros: true },
    }),
  );
  const balance = Number(account?.balanceMicros ?? 0n);
  return Math.max(0, Math.round(balance - usage.remainingMicros));
}

export async function platformTokensExhausted(
  prisma: TokenPrisma,
  organizationId: string,
): Promise<boolean> {
  if (!(await isHostedSaas(prisma))) return false;
  const { unlockPlanTokens } = await import("./plan-token-unlock.js");
  await unlockPlanTokens(prisma, organizationId);
  const usage = await platformTokenUsage(prisma, organizationId);
  return usage.remainingMicros <= 0;
}

/** Unlock this week's plan tokens, then read the hosted balance. */
export async function hostedPlatformTokenUsage(
  prisma: TokenPrisma,
  organizationId: string,
  now = new Date(),
): Promise<PlatformTokenUsage> {
  const { unlockPlanTokens } = await import("./plan-token-unlock.js");
  await unlockPlanTokens(prisma, organizationId, now);
  return platformTokenUsage(prisma, organizationId, now);
}

/** The hosted token fields billing status sends to web and mobile. */
export function platformTokenStatus(usage: PlatformTokenBalance): PlatformTokenBalance {
  return {
    remainingTokens: usage.remainingTokens,
    usedTokens: usage.usedTokens,
    grantedTokens: usage.grantedTokens,
    usedByService: usage.usedByService,
    ...(usage.weeklyLimitTokens !== undefined
      ? { weeklyLimitTokens: usage.weeklyLimitTokens }
      : {}),
    ...(usage.monthlyLimitTokens !== undefined
      ? { monthlyLimitTokens: usage.monthlyLimitTokens }
      : {}),
    ...(usage.weekRemainingTokens !== undefined
      ? { weekRemainingTokens: usage.weekRemainingTokens }
      : {}),
    ...(usage.weekResetsAt ? { weekResetsAt: usage.weekResetsAt } : {}),
    ...(usage.monthResetsAt ? { monthResetsAt: usage.monthResetsAt } : {}),
    ...(usage.weekUsedPercent !== undefined ? { weekUsedPercent: usage.weekUsedPercent } : {}),
    ...(usage.monthUsedPercent !== undefined ? { monthUsedPercent: usage.monthUsedPercent } : {}),
    ...(usage.topUpTokens !== undefined ? { topUpTokens: usage.topUpTokens } : {}),
  };
}

/** Service costs across every organization in a period, for the admin revenue split. */
export async function platformServiceCosts(
  prisma: TokenPrisma,
  since: Date,
  now = new Date(),
): Promise<
  { llm: number; computer: number; voice: number; media: number } & {
    currency: string;
    inCurrency: {
      llm: number;
      computer: number;
      voice: number;
      media: number;
      integrations: number;
    };
    platformFeeInCurrency: number;
  }
> {
  const [versions, currency] = await Promise.all([
    loadPlatformTokenRates(prisma),
    billingCurrency(prisma),
  ]);
  const [llm, runs, integrationRows, speech, media] = await Promise.all([
    runAsSystem("read LLM spend for revenue split", () =>
      prisma.modelCreditEntry.findMany({
        where: { createdAt: { gte: since }, amountMicros: { lt: 0n }, callId: { not: null } },
        select: { amountMicros: true, createdAt: true },
      }),
    ),
    computerRuns(prisma, undefined, since),
    integrationEffects(prisma, versions, undefined, since),
    runAsSystem("read speech spend for revenue split", () =>
      prisma.speechCost.findMany({
        where: { createdAt: { gte: since } },
        select: { accountedMicros: true, createdAt: true },
      }),
    ),
    runAsSystem("read media spend for revenue split", () =>
      prisma.mediaCharge.findMany({
        where: { createdAt: { gte: since } },
        select: { amountMicros: true, createdAt: true },
      }),
    ),
  ]);
  let feeCurrency = 0;
  const feeOf = (micros: number, at: Date) => {
    const rate = rateAt(versions, at);
    return ((micros * feeFactor(rate) - micros) / 1_000_000) * usdToCurrencyRate(currency, rate);
  };
  let llmMicros = 0;
  let llmCurrency = 0;
  for (const entry of llm) {
    const micros = Math.max(0, -Number(entry.amountMicros));
    llmMicros += micros;
    feeCurrency += feeOf(micros, entry.createdAt);
    llmCurrency +=
      (micros / 1_000_000) * usdToCurrencyRate(currency, rateAt(versions, entry.createdAt));
  }
  let computerMicros = 0;
  let computerCurrency = 0;
  for (const run of runs) {
    const clipped = {
      ...run,
      startedAt: run.startedAt < since ? since : run.startedAt,
    };
    const cost = computerRunCost(clipped, versions, now, currency);
    computerMicros += cost.micros;
    computerCurrency += cost.currencyAmount;
    feeCurrency += cost.feeCurrency;
  }
  let voiceMicros = 0;
  let voiceCurrency = 0;
  for (const row of speech) {
    const rate = rateAt(versions, row.createdAt);
    const micros = Number(row.accountedMicros) * rate.voiceMultiplier;
    voiceMicros += micros;
    feeCurrency += feeOf(micros, row.createdAt);
    voiceCurrency += (micros / 1_000_000) * usdToCurrencyRate(currency, rate);
  }
  let mediaMicros = 0;
  let mediaCurrency = 0;
  for (const row of media) {
    const rate = rateAt(versions, row.createdAt);
    const micros = row.amountMicros * rate.mediaMultiplier;
    mediaMicros += micros;
    feeCurrency += feeOf(micros, row.createdAt);
    mediaCurrency += (micros / 1_000_000) * usdToCurrencyRate(currency, rate);
  }
  const integrations = integrationCost(integrationRows, versions, currency);
  feeCurrency += integrations.feeCurrency;
  return {
    llm: llmMicros / 1_000_000,
    computer: computerMicros / 1_000_000,
    voice: voiceMicros / 1_000_000,
    media: mediaMicros / 1_000_000,
    currency,
    inCurrency: {
      llm: llmCurrency,
      computer: computerCurrency,
      voice: voiceCurrency,
      media: mediaCurrency,
      integrations: integrations.currencyAmount,
    },
    platformFeeInCurrency: feeCurrency,
  };
}
