import { createDb, recordComputerRunStart, recordUsage, runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminUsageSummary } from "./usage.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

describePostgres("admin usage by credential (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const googleId = `usage-google-${suffix}`;
  const e2bId = `usage-e2b-${suffix}`;
  const userId = `usage-user-${suffix}`;
  const spaceId = `usage-space-${suffix}`;
  const organizationId = `usage-org-${suffix}`;
  const computerId = `usage-computer-${suffix}`;
  let db: ReturnType<typeof createDb>;
  let settings: { computerProvider: string | null; computerProviderCipher: string | null } | null =
    null;

  beforeAll(async () => {
    db = createDb(databaseUrl!);
    await runAsSystem("seed admin usage fixture", async () => {
      settings = await db.prisma.deploymentSettings.findUnique({
        where: { id: "default" },
        select: { computerProvider: true, computerProviderCipher: true },
      });
      await db.prisma.deploymentSettings.updateMany({
        where: { id: "default" },
        data: { computerProvider: null, computerProviderCipher: null },
      });
      await db.prisma.user.create({
        data: { id: userId, name: "Usage", email: `${userId}@example.test`, emailVerified: false },
      });
      await db.prisma.organization.create({
        data: { id: organizationId, name: "Usage", slug: organizationId, createdAt: new Date() },
      });
      await db.prisma.space.create({
        data: { id: spaceId, organizationId, name: "Usage" },
      });
      await db.prisma.deploymentCredential.createMany({
        data: [
          {
            id: googleId,
            category: "ai_model",
            provider: "google",
            label: "Google Pool",
            ciphertext: "sealed",
            keyHint: "••••test",
            enabled: true,
            isDefault: true,
          },
          {
            id: e2bId,
            category: "sandbox",
            provider: "e2b",
            label: "E2B Sandboxes Pool",
            ciphertext: "sealed",
            keyHint: "••••e2b",
            enabled: true,
            isDefault: true,
          },
        ],
      });
      await recordUsage(
        db.prisma,
        {
          type: "usage",
          provider: "google",
          model: "gemini-2.5-flash",
          callId: `usage-call-${suffix}`,
          inputTokens: 40,
          outputTokens: 10,
          totalTokens: 50,
          costUsd: 0.01,
        },
        {
          spaceId,
          userId,
          deploymentCredentialId: googleId,
        },
      );
      await recordUsage(
        db.prisma,
        {
          type: "usage",
          provider: "google",
          model: "gemini-2.5-flash",
          callId: `usage-old-${suffix}`,
          inputTokens: 8,
          outputTokens: 2,
          totalTokens: 10,
        },
        { spaceId, userId },
      );
      await recordComputerRunStart(
        db.prisma,
        {
          id: computerId,
          spaceId,
          userId,
          kind: "e2b",
          providerRef: `sandbox-${suffix}`,
        },
        new Date(Date.now() - 3_600_000),
      );
    });
  });

  afterAll(async () => {
    if (!db) return;
    await runAsSystem("clean admin usage fixture", async () => {
      await db.prisma.usageRecord.deleteMany({ where: { userId } });
      await db.prisma.computerRun.deleteMany({ where: { computerId } });
      await db.prisma.deploymentCredential.deleteMany({
        where: { id: { in: [googleId, e2bId] } },
      });
      await db.prisma.space.deleteMany({ where: { id: spaceId } });
      await db.prisma.organization.deleteMany({ where: { id: organizationId } });
      await db.prisma.user.deleteMany({ where: { id: userId } });
      if (settings) {
        await db.prisma.deploymentSettings.updateMany({
          where: { id: "default" },
          data: settings,
        });
      }
    });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  it("lands pooled model and computer use on the saved key, and older rows on the provider", async () => {
    const summary = await getAdminUsageSummary({ prisma: db.prisma }, "all");
    const google = summary.rows.find((row) => row.credentialId === googleId);
    const e2b = summary.rows.find((row) => row.credentialId === e2bId);
    const older = summary.rows.find(
      (row) => row.unassigned && row.category === "ai_model" && row.provider === "google",
    );
    expect(google?.totalTokens).toBeGreaterThanOrEqual(50);
    expect(google?.modelCalls).toBeGreaterThanOrEqual(1);
    expect(e2b?.computerSeconds).toBeGreaterThan(0);
    expect(older?.totalTokens).toBeGreaterThanOrEqual(10);
    const run = await runAsSystem("read recorded computer credential", () =>
      db.prisma.computerRun.findFirst({
        where: { computerId },
        select: { deploymentCredentialId: true },
      }),
    );
    expect(run?.deploymentCredentialId).toBe(e2bId);
  });
});
