import type {
  AdminUsageRange,
  AdminUsageRow,
  AdminUsageSummary,
  CredentialCategory,
} from "@rakazo/contracts";
import {
  computerRunCost,
  loadPlatformTokenRates,
  mediaUsagePlatformTokens,
  modelUsagePlatformTokens,
  Prisma,
  runAsSystem,
  speechUsagePlatformTokens,
} from "@rakazo/db";
import type { RouterDeps } from "../router.js";

const DAY_MS = 86_400_000;
function rangeStart(range: AdminUsageRange, now: Date): Date | null {
  if (range === "all") return null;
  if (range === "today") {
    const start = new Date(now);
    start.setUTCHours(0, 0, 0, 0);
    return start;
  }
  return new Date(now.getTime() - (range === "7d" ? 7 : 30) * DAY_MS);
}

function emptyRow(
  partial: Pick<
    AdminUsageRow,
    "credentialId" | "category" | "provider" | "label" | "keyHint" | "enabled" | "unassigned"
  >,
): AdminUsageRow {
  return {
    ...partial,
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    computerSeconds: 0,
    speechUnits: 0,
    mediaGenerations: 0,
    platformTokens: 0,
  };
}

function categoryOf(value: string): CredentialCategory {
  if (
    value === "ai_model" ||
    value === "billing" ||
    value === "sandbox" ||
    value === "email" ||
    value === "media" ||
    value === "voice" ||
    value === "search"
  )
    return value;
  return "ai_model";
}

export async function getAdminUsageSummary(
  deps: Pick<RouterDeps, "prisma">,
  range: AdminUsageRange = "30d",
  now = new Date(),
): Promise<AdminUsageSummary> {
  const since = rangeStart(range, now);
  const windowStart = since ?? new Date(0);

  return runAsSystem("read admin credential usage", async () => {
    const [credentials, versions, usage, runs, speech, media] = await Promise.all([
      deps.prisma.deploymentCredential.findMany({
        orderBy: [
          { category: "asc" },
          { isDefault: "desc" },
          { priority: "asc" },
          { createdAt: "asc" },
        ],
        select: {
          id: true,
          category: true,
          provider: true,
          label: true,
          keyHint: true,
          enabled: true,
        },
      }),
      loadPlatformTokenRates(deps.prisma),
      deps.prisma.usageRecord.findMany({
        where: since ? { createdAt: { gte: since } } : undefined,
        select: {
          deploymentCredentialId: true,
          provider: true,
          inputTokens: true,
          outputTokens: true,
          totalTokens: true,
          costUsd: true,
          operationKind: true,
          createdAt: true,
        },
      }),
      deps.prisma.$queryRaw<
        Array<{
          deploymentCredentialId: string | null;
          kind: string;
          size: string | null;
          ownConnection: boolean;
          startedAt: Date;
          endedAt: Date | null;
          seconds: number;
        }>
      >(Prisma.sql`
        SELECT r."deploymentCredentialId", r."kind", r."size", r."ownConnection", r."startedAt", r."endedAt",
          EXTRACT(EPOCH FROM (
            LEAST(COALESCE(r."endedAt", ${now}::timestamp(3)), ${now}::timestamp(3))
            - GREATEST(r."startedAt", ${windowStart}::timestamp(3))
          ))::float8 AS "seconds"
        FROM "computer_runs" AS r
        WHERE r."startedAt" < ${now}::timestamp(3)
          AND (r."endedAt" IS NULL OR r."endedAt" > ${windowStart}::timestamp(3))
      `),
      deps.prisma.speechCost.findMany({
        where: since ? { createdAt: { gte: since } } : undefined,
        select: {
          deploymentCredentialId: true,
          provider: true,
          units: true,
          accountedMicros: true,
          createdAt: true,
        },
      }),
      deps.prisma.mediaCharge.findMany({
        where: since ? { createdAt: { gte: since } } : undefined,
        select: { amountMicros: true, createdAt: true },
      }),
    ]);

    const byId = new Map(credentials.map((row) => [row.id, row]));
    const rows = new Map<string, AdminUsageRow>();
    for (const credential of credentials) {
      rows.set(
        credential.id,
        emptyRow({
          credentialId: credential.id,
          category: categoryOf(credential.category),
          provider: credential.provider,
          label: credential.label,
          keyHint: credential.keyHint,
          enabled: credential.enabled,
          unassigned: false,
        }),
      );
    }

    const unassigned = (category: CredentialCategory, provider: string) => {
      const key = `unassigned:${category}:${provider}`;
      const existing = rows.get(key);
      if (existing) return existing;
      const row = emptyRow({
        credentialId: null,
        category,
        provider,
        label: provider,
        keyHint: null,
        enabled: true,
        unassigned: true,
      });
      rows.set(key, row);
      return row;
    };

    const target = (
      credentialId: string | null | undefined,
      category: CredentialCategory,
      provider: string,
    ) => {
      if (credentialId && byId.has(credentialId)) return rows.get(credentialId)!;
      return unassigned(category, provider);
    };

    let modelTokens = 0;
    let computerSeconds = 0;
    let platformTokens = 0;

    for (const record of usage) {
      const row = target(record.deploymentCredentialId, "ai_model", record.provider);
      const input = record.inputTokens ?? 0;
      const output = record.outputTokens ?? 0;
      const total = record.totalTokens ?? input + output;
      row.modelCalls += 1;
      row.inputTokens += input;
      row.outputTokens += output;
      row.totalTokens += total;
      const tokens = modelUsagePlatformTokens(record, versions, record.createdAt);
      row.platformTokens += tokens;
      modelTokens += total;
      platformTokens += tokens;
    }

    for (const run of runs) {
      const seconds = Math.max(0, run.seconds);
      const row = target(run.deploymentCredentialId, "sandbox", run.kind);
      row.computerSeconds += seconds;
      const clipped = {
        kind: run.kind,
        size: run.size,
        ownConnection: run.ownConnection,
        startedAt: new Date(Math.max(run.startedAt.getTime(), windowStart.getTime())),
        endedAt: run.endedAt,
      };
      const tokens = computerRunCost(clipped, versions, now).tokens;
      row.platformTokens += tokens;
      computerSeconds += seconds;
      platformTokens += tokens;
    }

    for (const cost of speech) {
      const row = target(cost.deploymentCredentialId, "voice", cost.provider);
      row.speechUnits += cost.units ?? 0;
      const tokens = speechUsagePlatformTokens(
        Number(cost.accountedMicros),
        versions,
        cost.createdAt,
      );
      row.platformTokens += tokens;
      platformTokens += tokens;
    }

    const mediaKeys = credentials.filter((row) => row.category === "media" && row.enabled);
    const mediaCredential = mediaKeys.length === 1 ? mediaKeys[0] : undefined;
    for (const charge of media) {
      const row = mediaCredential ? rows.get(mediaCredential.id)! : unassigned("media", "media");
      row.mediaGenerations += 1;
      const tokens = mediaUsagePlatformTokens(charge.amountMicros, versions, charge.createdAt);
      row.platformTokens += tokens;
      platformTokens += tokens;
    }

    const listed = [...rows.values()].filter((row) => {
      if (!row.unassigned) return true;
      return (
        row.modelCalls > 0 ||
        row.computerSeconds > 0 ||
        row.speechUnits > 0 ||
        row.mediaGenerations > 0
      );
    });
    listed.sort((left, right) => {
      if (left.unassigned !== right.unassigned) return left.unassigned ? 1 : -1;
      if (left.category !== right.category) return left.category.localeCompare(right.category);
      return left.label.localeCompare(right.label);
    });

    return {
      range,
      modelTokens,
      computerSeconds,
      platformTokens,
      rows: listed,
    };
  });
}
