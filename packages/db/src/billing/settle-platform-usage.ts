import { withPlatformFee } from "@rakazo/contracts";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import {
  allocateCreditLotsAt,
  allocatedMicros,
  expireCreditLots,
  prepareCreditLots,
  returnCreditLots,
  storedCreditAllocations,
} from "./model-credit-lots.js";
import { creditAccount } from "./model-credits.js";
import { organizationPlan } from "./organization-plan.js";
import { billingMonthWindow, billingWeekWindow } from "./plan-token-schedule.js";
import type { PlatformTokenRateVersion } from "./platform-tokens.js";
import {
  computerRunCost,
  isHostedSaas,
  loadPlatformTokenRates,
  mediaUsagePlatformTokens,
  modelUsagePlatformTokens,
  rateAt,
  speechUsagePlatformTokens,
} from "./platform-tokens.js";

type UsageCharge = {
  source: string;
  at: Date;
  micros: bigint;
};

function chargedMicros(tokens: number, versions: readonly PlatformTokenRateVersion[], at: Date) {
  const rate = rateAt(versions, at);
  return BigInt(Math.max(0, Math.round(tokens * rate.microsPerToken)));
}

function feeFactor(rate: PlatformTokenRateVersion) {
  return withPlatformFee(1, rate.platformFeePercent);
}

function creditPeriodBoundaries(
  period: { start: Date; end: Date },
  start: Date,
  end: Date,
): Date[] {
  const bounds: Date[] = [];
  let cursor = start;
  while (cursor < end) {
    const month = billingMonthWindow(period.start, period.end, cursor);
    if (!month) break;
    const week = billingWeekWindow(month, cursor);
    if (!week || week.end <= cursor) break;
    if (week.end > start && week.end < end) bounds.push(week.end);
    cursor = week.end;
  }
  return bounds;
}

async function restoreUsedLotsAt(
  tx: Prisma.TransactionClient,
  organizationId: string,
  amount: bigint,
  at: Date,
  now: Date,
) {
  if (amount <= 0n) return;
  const lots = await tx.modelCreditLot.findMany({
    where: {
      organizationId,
      createdAt: { lte: at },
      usedMicros: { gt: 0n },
      OR: [{ expiresAt: null }, { expiresAt: { gt: at } }],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  await returnCreditLots(
    tx,
    lots.map((lot) => ({ lotId: lot.id, amountMicros: lot.usedMicros.toString() })),
    amount,
    now,
  );
}

async function computerCharges(
  prisma: PrismaClient,
  organizationId: string,
  versions: readonly PlatformTokenRateVersion[],
  now: Date,
): Promise<UsageCharge[]> {
  if (typeof prisma.$queryRaw !== "function") return [];
  const runs = await runAsSystem("read computer runs to settle platform tokens", () =>
    prisma.$queryRaw<
      Array<{
        id: string;
        kind: string;
        size: string | null;
        ownConnection: boolean;
        startedAt: Date;
        endedAt: Date | null;
      }>
    >(Prisma.sql`
      SELECT r."id", r."kind", r."size", r."ownConnection", r."startedAt", r."endedAt"
      FROM "computer_runs" AS r
      JOIN "spaces" AS s ON s."id" = r."spaceId"
      WHERE s."organizationId" = ${organizationId}
    `),
  );
  const charges: UsageCharge[] = [];
  for (const run of runs) {
    const end = run.endedAt && run.endedAt < now ? run.endedAt : now;
    if (end <= run.startedAt) continue;
    const plan = await organizationPlan(prisma, organizationId, run.startedAt);
    const boundaries = [
      run.startedAt,
      ...versions
        .map((version) => version.effectiveFrom)
        .filter((at) => at > run.startedAt && at < end),
      ...(plan.period ? creditPeriodBoundaries(plan.period, run.startedAt, end) : []),
      end,
    ].sort((a, b) => a.getTime() - b.getTime());
    for (let index = 0; index < boundaries.length - 1; index += 1) {
      const from = boundaries[index]!;
      const to = boundaries[index + 1]!;
      const cost = computerRunCost({ ...run, startedAt: from, endedAt: to }, versions, to);
      const micros = BigInt(Math.max(0, Math.round(cost.chargedMicros)));
      if (micros <= 0n) continue;
      charges.push({
        source: `usage:computer:${run.id}:${from.toISOString()}`,
        at: from,
        micros,
      });
    }
  }
  return charges;
}

async function applyCharge(
  tx: Prisma.TransactionClient,
  organizationId: string,
  charge: UsageCharge,
  now: Date,
) {
  const existing = await tx.modelCreditEntry.findUnique({ where: { source: charge.source } });
  if (existing && existing.organizationId !== organizationId)
    throw new Error("Platform usage belongs to another account");
  const settled = existing ? -existing.amountMicros : 0n;
  const account = await tx.modelCreditAccount.findUniqueOrThrow({
    where: { organizationId },
    select: { balanceMicros: true },
  });
  // Usage already happened, but an account must not be charged past zero.
  const room = account.balanceMicros > 0n ? account.balanceMicros : 0n;
  const payable = settled + room;
  // biome-ignore lint/complexity/useMathMinMax: Math.min does not take bigints.
  const micros = charge.micros > payable ? payable : charge.micros;
  const delta = micros - settled;
  if (delta === 0n) return;
  if (delta < 0n) {
    const relief = -delta;
    let remaining = relief;
    if (existing && existing.amountMicros < 0n) {
      const debit = -existing.amountMicros;
      // biome-ignore lint/complexity/useMathMinMax: Math.min does not take bigints.
      const reverse = remaining < debit ? remaining : debit;
      const allocations = await returnCreditLots(
        tx,
        storedCreditAllocations(existing),
        reverse,
        now,
      );
      remaining -= reverse;
      await tx.modelCreditEntry.update({
        where: { id: existing.id },
        data: {
          amountMicros: existing.amountMicros + reverse,
          allocations,
          fundedMicros: allocatedMicros(allocations),
        },
      });
    }
    if (remaining > 0n) await restoreUsedLotsAt(tx, organizationId, remaining, charge.at, now);
    if (existing) {
      await tx.modelCreditEntry.update({
        where: { id: existing.id },
        data: { amountMicros: -micros },
      });
    } else if (charge.micros !== 0n) {
      await tx.modelCreditEntry.create({
        data: {
          source: charge.source,
          organizationId,
          amountMicros: -micros,
          createdAt: charge.at,
        },
      });
    }
    await tx.modelCreditAccount.update({
      where: { organizationId },
      data: { balanceMicros: { increment: relief } },
    });
    return;
  }
  let remaining = delta;
  if (existing && existing.amountMicros > 0n) {
    // biome-ignore lint/complexity/useMathMinMax: Math.min does not take bigints.
    const reduce = remaining < existing.amountMicros ? remaining : existing.amountMicros;
    const allocations = await allocateCreditLotsAt(tx, organizationId, reduce, charge.at, now);
    remaining -= reduce;
    await tx.modelCreditEntry.update({
      where: { id: existing.id },
      data: {
        amountMicros: existing.amountMicros - reduce,
        allocations,
        fundedMicros: allocatedMicros(allocations),
      },
    });
  }
  if (remaining === 0n) {
    await tx.modelCreditAccount.update({
      where: { organizationId },
      data: { balanceMicros: { decrement: delta } },
    });
    return;
  }
  const allocations = await allocateCreditLotsAt(tx, organizationId, remaining, charge.at, now);
  if (existing) {
    const previous = storedCreditAllocations(existing);
    await tx.modelCreditEntry.update({
      where: { id: existing.id },
      data: {
        amountMicros: -micros,
        allocations: [...previous, ...allocations],
        fundedMicros: allocatedMicros([...previous, ...allocations]),
      },
    });
  } else {
    await tx.modelCreditEntry.create({
      data: {
        source: charge.source,
        organizationId,
        amountMicros: -micros,
        allocations,
        fundedMicros: allocatedMicros(allocations),
        createdAt: charge.at,
      },
    });
  }
  await tx.modelCreditAccount.update({
    where: { organizationId },
    data: { balanceMicros: { decrement: delta } },
  });
}

/**
 * Write hosted computer, voice, media, integration and platform-fee usage into the credit
 * ledger, charging the lots that were active when the usage happened.
 */
export async function settleHostedPlatformUsage(
  prisma: PrismaClient,
  organizationId: string,
  now = new Date(),
): Promise<void> {
  if (!(await isHostedSaas(prisma))) return;
  await creditAccount(prisma, organizationId);
  const versions = await loadPlatformTokenRates(prisma);
  const [entries, speech, media, integrations, llmUsage] = await Promise.all([
    runAsSystem("read model charges for platform fee settlement", () =>
      prisma.modelCreditEntry.findMany({
        where: {
          organizationId,
          callId: { not: null },
          pending: false,
          amountMicros: { lte: 0n },
        },
        select: { callId: true, amountMicros: true, createdAt: true },
      }),
    ),
    runAsSystem("read speech costs to settle platform tokens", () =>
      typeof prisma.speechCost?.findMany === "function"
        ? prisma.speechCost.findMany({
            where: { organizationId },
            select: { id: true, accountedMicros: true, createdAt: true },
          })
        : [],
    ),
    runAsSystem("read media charges to settle platform tokens", () =>
      typeof prisma.mediaCharge?.findMany === "function"
        ? prisma.mediaCharge.findMany({
            where: { organizationId },
            select: { id: true, amountMicros: true, createdAt: true },
          })
        : [],
    ),
    integrationCharges(prisma, organizationId, versions),
    runAsSystem("read model usage to settle platform fees", () =>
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
  const charges: UsageCharge[] = [
    ...(await computerCharges(prisma, organizationId, versions, now)),
    ...integrations,
  ];
  for (const row of speech) {
    const tokens = speechUsagePlatformTokens(Number(row.accountedMicros), versions, row.createdAt);
    const micros = chargedMicros(tokens, versions, row.createdAt);
    if (micros > 0n) charges.push({ source: `usage:voice:${row.id}`, at: row.createdAt, micros });
  }
  for (const row of media) {
    const tokens = mediaUsagePlatformTokens(row.amountMicros, versions, row.createdAt);
    const micros = chargedMicros(tokens, versions, row.createdAt);
    if (micros > 0n) charges.push({ source: `usage:media:${row.id}`, at: row.createdAt, micros });
  }
  for (const entry of entries) {
    if (!entry.callId) continue;
    const recorded = Number(-entry.amountMicros);
    const usage = usageByCall.get(entry.callId);
    const tokens = modelUsagePlatformTokens(
      {
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        costUsd: recorded / 1_000_000,
        operationKind: usage?.operationKind ?? null,
      },
      versions,
      entry.createdAt,
    );
    const customer = chargedMicros(tokens, versions, entry.createdAt);
    const fee = customer - BigInt(recorded);
    charges.push({
      source: `usage:llm-fee:${entry.callId}`,
      at: entry.createdAt,
      micros: fee,
    });
  }
  charges.sort((left, right) => left.at.getTime() - right.at.getTime());
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "organizationId" FROM model_credit_accounts WHERE "organizationId"=${organizationId} FOR UPDATE`;
    await prepareCreditLots(tx, organizationId, now);
    await expireCreditLots(tx, organizationId, now);
    for (const charge of charges) await applyCharge(tx, organizationId, charge, now);
  });
}

async function integrationCharges(
  prisma: PrismaClient,
  organizationId: string,
  versions: readonly PlatformTokenRateVersion[],
): Promise<UsageCharge[]> {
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
    const effects = await runAsSystem("read integration usage to settle platform tokens", () =>
      prisma.$queryRaw<
        Array<{
          id: string;
          createdAt: Date;
          kind: string;
          batchActions: unknown;
        }>
      >(Prisma.sql`
        SELECT e."id", e."createdAt", e."kind", e."batchActions"
        FROM "external_effects" AS e
        JOIN "spaces" AS s ON s."id" = e."spaceId"
        WHERE e."status" = 'completed'
          AND (${kindMatches})
          AND s."organizationId" = ${organizationId}
      `),
    );
    const charges: UsageCharge[] = [];
    for (const effect of effects) {
      const rate = rateAt(versions, effect.createdAt);
      const integration = rate.providerPrices?.integrations?.find((item) => {
        const match = item.usageMatch ?? item.provider;
        if (!effect.kind.toLowerCase().includes(match.toLowerCase())) return false;
        return !(item.freeUsage ?? []).some((free) =>
          effect.kind.toLowerCase().includes(free.toLowerCase()),
        );
      });
      if (!integration) continue;
      const price =
        integration.microsPerCall !== null
          ? integration.microsPerCall
          : (rate.manualPrices?.[`integration:${integration.provider}`] ?? null);
      if (price === null) continue;
      const calls =
        /MULTI_EXECUTE_TOOL/i.test(effect.kind) && Array.isArray(effect.batchActions)
          ? Math.max(1, effect.batchActions.length)
          : 1;
      const micros = BigInt(Math.max(0, Math.round(price * calls * feeFactor(rate))));
      if (micros > 0n)
        charges.push({
          source: `usage:integration:${effect.id}`,
          at: effect.createdAt,
          micros,
        });
    }
    return charges;
  } catch {
    return [];
  }
}
