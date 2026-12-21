import type { PlatformTokenBalance, PlatformTokenRates } from "@rakazo/contracts";
import { DEFAULT_PLATFORM_TOKEN_RATES } from "@rakazo/contracts";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";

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
  }));
}

export async function currentPlatformTokenRates(prisma: TokenPrisma, now = new Date()) {
  return rateAt(await loadPlatformTokenRates(prisma), now);
}

export async function isHostedSaas(prisma: Pick<PrismaClient, "deploymentSettings">) {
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
): { micros: number; tokens: number } {
  if (!computerBills(run)) return { micros: 0, tokens: 0 };
  const end = run.endedAt && run.endedAt < now ? run.endedAt : now;
  if (end <= run.startedAt) return { micros: 0, tokens: 0 };
  const boundaries = [
    run.startedAt,
    ...versions
      .map((version) => version.effectiveFrom)
      .filter((at) => at > run.startedAt && at < end),
    end,
  ].sort((a, b) => a.getTime() - b.getTime());
  let micros = 0;
  let tokens = 0;
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const from = boundaries[index]!;
    const to = boundaries[index + 1]!;
    const rate = rateAt(versions, from);
    const hours = (to.getTime() - from.getTime()) / 3_600_000;
    const part = hours * computerHourMicros(rate, run.size);
    micros += part;
    tokens += part / rate.microsPerToken;
  }
  return { micros, tokens };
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
  return micros / rateAt(versions, at).microsPerToken;
}

type PlatformTokenUsage = PlatformTokenBalance & {
  remainingMicros: number;
  costUsd: { llm: number; computer: number; voice: number; media: number };
};

/**
 * One balance for hosted SaaS. LLM spend is already in the credit ledger. Computer time,
 * speech and media are subtracted from that same balance.
 */
export async function platformTokenUsage(
  prisma: TokenPrisma,
  organizationId: string,
  now = new Date(),
): Promise<PlatformTokenUsage> {
  const versions = await loadPlatformTokenRates(prisma);
  const [account, entries, runs, speech, media, llmUsage] = await Promise.all([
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
  let llmAdjustmentMicros = 0;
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
    llmAdjustmentMicros += charged - -amount;
    llmMicros += charged;
    const tokens = charged / rate.microsPerToken;
    llmTokens += tokens;
    ledgerTokens -= tokens;
  }

  let computerMicros = 0;
  let computerTokens = 0;
  for (const run of runs) {
    const cost = computerRunCost(run, versions, now);
    computerMicros += cost.micros;
    computerTokens += cost.tokens;
  }

  let voiceMicros = 0;
  let voiceTokens = 0;
  for (const row of speech) {
    const micros = Number(row.accountedMicros) * rateAt(versions, row.createdAt).voiceMultiplier;
    voiceMicros += micros;
    voiceTokens += tokensFor(micros, versions, row.createdAt);
  }

  let mediaMicros = 0;
  let mediaTokens = 0;
  for (const row of media) {
    const micros = row.amountMicros * rateAt(versions, row.createdAt).mediaMultiplier;
    mediaMicros += micros;
    mediaTokens += tokensFor(micros, versions, row.createdAt);
  }

  const balanceMicros = Number(account?.balanceMicros ?? 0n);
  // Ledger entries and the account can differ after expiry; the account is the spendable credit.
  const creditMicros = balanceMicros - llmAdjustmentMicros;
  const remainingMicros = creditMicros - computerMicros - voiceMicros - mediaMicros;
  const remainingTokens = ledgerTokens - computerTokens - voiceTokens - mediaTokens;
  const usedTokens = llmTokens + computerTokens + voiceTokens + mediaTokens;

  return {
    remainingTokens,
    usedTokens,
    grantedTokens,
    usedByService: {
      llm: llmTokens,
      computer: computerTokens,
      voice: voiceTokens,
      media: mediaTokens,
    },
    remainingMicros,
    costUsd: {
      llm: llmMicros / 1_000_000,
      computer: computerMicros / 1_000_000,
      voice: voiceMicros / 1_000_000,
      media: mediaMicros / 1_000_000,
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
  const usage = await platformTokenUsage(prisma, organizationId);
  return usage.remainingMicros <= 0;
}

/** Service costs across every organization in a period, for the admin revenue split. */
export async function platformServiceCosts(
  prisma: TokenPrisma,
  since: Date,
  now = new Date(),
): Promise<{ llm: number; computer: number; voice: number; media: number }> {
  const versions = await loadPlatformTokenRates(prisma);
  const [llm, runs, speech, media] = await Promise.all([
    runAsSystem("read LLM spend for revenue split", () =>
      prisma.modelCreditEntry.aggregate({
        where: { createdAt: { gte: since }, amountMicros: { lt: 0n }, callId: { not: null } },
        _sum: { amountMicros: true },
      }),
    ),
    computerRuns(prisma, undefined, since),
    runAsSystem("read speech spend for revenue split", () =>
      prisma.speechCost.aggregate({
        where: { createdAt: { gte: since } },
        _sum: { accountedMicros: true },
      }),
    ),
    runAsSystem("read media spend for revenue split", () =>
      prisma.mediaCharge.aggregate({
        where: { createdAt: { gte: since } },
        _sum: { amountMicros: true },
      }),
    ),
  ]);
  let computerMicros = 0;
  for (const run of runs) {
    const clipped = {
      ...run,
      startedAt: run.startedAt < since ? since : run.startedAt,
    };
    computerMicros += computerRunCost(clipped, versions, now).micros;
  }
  const current = rateAt(versions, now);
  return {
    llm: Math.max(0, -Number(llm._sum.amountMicros ?? 0n)) / 1_000_000,
    computer: computerMicros / 1_000_000,
    voice: (Number(speech._sum.accountedMicros ?? 0n) * current.voiceMultiplier) / 1_000_000,
    media: ((media._sum.amountMicros ?? 0) * current.mediaMultiplier) / 1_000_000,
  };
}
