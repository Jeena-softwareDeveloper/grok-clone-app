import type { BillingProvider, TransactionalEmailProvider } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { requireAdmin } from "../auth/admins.js";
import type { BillingService } from "../billing/billing.js";
import type { RouterDeps } from "../router.js";
import { getAdminConfig, updateAdminConfig } from "./config.js";
import { listAdminCredentials, upsertAdminCredential } from "./credentials.js";
import { setAdminCustomerPlan } from "./customers.js";
import { getAdminDashboardSummary } from "./dashboard.js";
import { executeAdminRefund, previewAdminRefund } from "./refunds.js";

const actor = { userId: "admin-1", spaceId: "space-1" };

describe("requireAdmin", () => {
  it("allows verified emails in JEENORA_ADMIN_EMAILS and rejects others", async () => {
    const prisma = {
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ email: "owner@example.com", emailVerified: true })
          .mockResolvedValueOnce({ email: "user@example.com", emailVerified: true })
          .mockResolvedValueOnce({ email: "owner@example.com", emailVerified: false }),
      },
    } as unknown as PrismaClient;

    await expect(
      requireAdmin({ prisma, env: { adminEmails: ["owner@example.com"] } }, "u1"),
    ).resolves.toBeUndefined();
    await expect(
      requireAdmin({ prisma, env: { adminEmails: ["owner@example.com"] } }, "u2"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      requireAdmin({ prisma, env: { adminEmails: ["owner@example.com"] } }, "u3"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("getAdminDashboardSummary", () => {
  it("aggregates users, revenue, credits, and run health", async () => {
    const prisma = {
      user: {
        count: vi.fn().mockResolvedValueOnce(12).mockResolvedValueOnce(4),
      },
      deploymentSettings: {
        findUnique: vi.fn().mockResolvedValue({
          saasMode: "hosted_only",
          freeTierEnabled: false,
          billingProvider: "test_billing",
          billingCurrency: "inr",
        }),
      },
      organization: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "org-1",
            name: "Paid Org",
            createdAt: new Date(),
            suspendedAt: null,
            billing: { status: "active", byokTier: "pro", creditAmountCents: null },
            modelCredits: { balanceMicros: 500_000n },
            members: [{ user: { email: "paid@example.com" } }],
          },
          {
            id: "org-2",
            name: "Suspended Org",
            createdAt: new Date(),
            suspendedAt: new Date(),
            billing: { status: "active", byokTier: "pro", creditAmountCents: null },
            modelCredits: { balanceMicros: 0n },
            members: [{ user: { email: "sus@example.com" } }],
          },
          {
            id: "org-3",
            name: "Free Org",
            createdAt: new Date(),
            suspendedAt: null,
            billing: null,
            modelCredits: { balanceMicros: 100_000n, byokFreeUntil: null, freeByokTiers: [] },
            members: [{ user: { email: "free@example.com" } }],
          },
          {
            id: "org-4",
            name: "Comp Org",
            createdAt: new Date(),
            suspendedAt: null,
            billing: { status: "canceled", byokTier: null, creditAmountCents: null },
            modelCredits: {
              balanceMicros: 0n,
              byokFreeUntil: new Date(Date.now() + 86_400_000),
              freeByokTiers: [{ tier: "pro", expiresAt: new Date(Date.now() + 86_400_000) }],
            },
            members: [{ user: { email: "comp@example.com" } }],
          },
        ]),
      },
      run: {
        count: vi.fn().mockResolvedValueOnce(40).mockResolvedValueOnce(2),
      },
      deploymentCredential: {
        count: vi.fn().mockResolvedValue(3),
      },
      billingPaymentRecord: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "pay-1",
            amountMinor: 49900,
            refundedMinor: 10000,
            currency: "inr",
            status: "partially_refunded",
            createdAt: new Date(),
            organizationId: "org-1",
            customerId: "cus-1",
            userId: null,
          },
          {
            id: "pay-2",
            amountMinor: 2000,
            refundedMinor: 0,
            currency: "usd",
            status: "captured",
            createdAt: new Date(),
            organizationId: "org-1",
            customerId: "cus-1",
            userId: null,
          },
        ]),
      },
      saasPlan: { findMany: vi.fn().mockResolvedValue([]) },
      modelCreditEntry: {
        aggregate: vi.fn().mockResolvedValue({ _sum: { amountMicros: -250_000n } }),
      },
      modelCreditAccount: {
        aggregate: vi.fn().mockResolvedValue({ _sum: { balanceMicros: 600_000n } }),
      },
    } as unknown as PrismaClient;

    const summary = await getAdminDashboardSummary({ prisma, billing: undefined });
    expect(summary.totalUsers).toBe(12);
    expect(summary.newUsersLast7d).toBe(4);
    expect(summary.paidCustomers).toBe(1);
    expect(summary.suspendedOrganizations).toBe(1);
    expect(summary.complimentaryCustomers).toBe(1);
    expect(summary.freeUsers).toBe(1);
    expect(summary.recentCustomers.find((c) => c.name === "Comp Org")).toMatchObject({
      planLabel: "PRO",
      status: "complimentary",
    });
    // Only the deployment's billing currency is summed.
    expect(summary.totalRevenueMinor).toBe(39900);
    expect(summary.revenueLast30dMinor).toBe(39900);
    expect(summary.refundedLast30dMinor).toBe(10000);
    expect(summary.activeAiCredentials).toBe(3);
    expect(summary.runsLast24h).toBe(40);
    expect(summary.failedRunsLast24h).toBe(2);
    expect(summary.saasMode).toBe("hosted_only");
    expect(summary.freeTierEnabled).toBe(false);
  });
});

describe("admin refunds", () => {
  it("computes refundable amount and estimated credit clawback", async () => {
    const prisma = {
      billingPaymentRecord: {
        findUnique: vi.fn().mockResolvedValue({
          id: "pay-1",
          provider: "test_billing",
          providerPaymentId: "pay_ext_1",
          organizationId: "org-1",
          currency: "inr",
          amountMinor: 50000,
          refundedMinor: 10000,
        }),
      },
      modelCreditAccount: {
        findUnique: vi.fn().mockResolvedValue({ balanceMicros: 3_000_000n }),
      },
      modelCreditEntry: {
        findUnique: vi.fn().mockResolvedValue({ amountMicros: 5_000_000n }),
      },
    } as unknown as PrismaClient;

    const preview = await previewAdminRefund({ prisma }, "pay-1");
    expect(preview.refundableMinor).toBe(40000);
    expect(preview.currentCreditBalanceCents).toBe(300);
    expect(preview.estimatedCreditClawbackCents).toBe(300);
  });

  it("estimates clawback from the hosted saas-payment credit source", async () => {
    const findUnique = vi.fn(async ({ where }: { where: { source: string } }) =>
      where.source === "purchase:saas-payment:pay_ext_1" ? { amountMicros: 8_000_000n } : null,
    );
    const prisma = {
      billingPaymentRecord: {
        findUnique: vi.fn().mockResolvedValue({
          id: "pay-1",
          provider: "razorpay",
          providerPaymentId: "pay_ext_1",
          organizationId: "org-1",
          currency: "inr",
          amountMinor: 50000,
          refundedMinor: 0,
        }),
      },
      modelCreditAccount: {
        findUnique: vi.fn().mockResolvedValue({ balanceMicros: 8_000_000n }),
      },
      modelCreditEntry: { findUnique },
    } as unknown as PrismaClient;

    const preview = await previewAdminRefund({ prisma }, "pay-1");
    expect(findUnique).toHaveBeenCalledWith({
      where: { source: "purchase:saas-payment:pay_ext_1" },
      select: { amountMicros: true },
    });
    expect(preview.estimatedCreditClawbackCents).toBe(800);
  });

  it("executes a partial refund and claws back proportional credits", async () => {
    const createEntry = vi.fn();
    const updateAccount = vi.fn();
    const updatePayment = vi.fn();
    const createAudit = vi.fn();

    const tx = {
      modelCreditEntry: { create: createEntry },
      modelCreditAccount: { update: updateAccount },
    };
    const prisma = {
      billingPaymentRecord: {
        findUnique: vi.fn().mockResolvedValue({
          id: "pay-1",
          provider: "test_billing",
          providerPaymentId: "pay_ext_1",
          organizationId: "org-1",
          currency: "inr",
          amountMinor: 50000,
          refundedMinor: 0,
        }),
        update: updatePayment,
      },
      modelCreditAccount: {
        findUnique: vi.fn().mockResolvedValue({ balanceMicros: 10_000_000n }),
      },
      modelCreditEntry: {
        findUnique: vi.fn().mockResolvedValue({ amountMicros: 10_000_000n }),
      },
      billingAuditEvent: { create: createAudit },
      organization: {
        update: vi.fn().mockResolvedValue({ syncVersion: 2 }),
      },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    const billing = {
      providerId: "test_billing",
      refundPayment: vi.fn().mockResolvedValue({
        refundId: "rfnd_1",
        amountMinor: 25000,
        currency: "inr",
        status: "processed",
      }),
    } as unknown as BillingProvider;

    const res = await executeAdminRefund(
      { prisma, billing: billing as unknown as BillingService },
      actor,
      {
        paymentId: "pay-1",
        amountMinor: 25000,
        reason: "requested",
        clawbackCredits: true,
      },
    );

    expect(res).toEqual({
      ok: true,
      refundId: "rfnd_1",
      refundedMinor: 25000,
      status: "partially_refunded",
    });
    expect(updatePayment).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ refundedMinor: 25000, status: "partially_refunded" }),
      }),
    );
    expect(createEntry).toHaveBeenCalledWith({
      data: {
        organizationId: "org-1",
        source: "refund_clawback:rfnd_1",
        amountMicros: -5_000_000n,
      },
    });
    expect(createAudit).toHaveBeenCalledTimes(1);
    // The clawback entry already journals the wallet change the reconciler sums.
    expect(createAudit.mock.calls[0]?.[0].data).not.toHaveProperty("amountMicros");
  });

  it("syncs the customer after a hosted refund instead of clawing back by hand", async () => {
    const updatePayment = vi.fn();
    const createEntry = vi.fn();
    const prisma = {
      billingPaymentRecord: {
        findUnique: vi.fn().mockResolvedValue({
          id: "pay-1",
          provider: "razorpay",
          providerPaymentId: "pay_ext_1",
          organizationId: "org-1",
          customerId: "cust_1",
          currency: "inr",
          amountMinor: 50000,
          refundedMinor: 0,
        }),
        update: updatePayment,
      },
      deploymentSettings: {
        findUnique: vi.fn().mockResolvedValue({ saasMode: "hosted_only" }),
      },
      billingAuditEvent: { create: vi.fn() },
      organization: { update: vi.fn().mockResolvedValue({ syncVersion: 2 }) },
    } as unknown as PrismaClient;
    const billing = {
      refundPayment: vi.fn().mockResolvedValue({
        refundId: "rfnd_1",
        amountMinor: 50000,
        status: "processed",
      }),
      sync: vi.fn().mockResolvedValue(undefined),
    };

    await executeAdminRefund({ prisma, billing: billing as unknown as BillingService }, actor, {
      paymentId: "pay-1",
      clawbackCredits: true,
    });

    expect(billing.sync).toHaveBeenCalledWith("cust_1");
    expect(createEntry).not.toHaveBeenCalled();
  });
});

describe("admin config & credentials", () => {
  it("lists credentials without returning ciphertext secrets", async () => {
    const prisma = {
      deploymentCredential: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "cred-1",
            category: "ai_model",
            provider: "ai_pool",
            label: "Primary Key",
            ciphertext: "super-secret-encrypted-blob",
            keyHint: "••••9876",
            enabled: true,
            isDefault: true,
            allowedModels: ["default-model"],
            priority: 100,
            lastVerifiedAt: null,
            lastError: null,
            updatedAt: new Date("2026-12-16T00:00:00Z"),
          },
        ]),
      },
    } as unknown as PrismaClient;

    const result = await listAdminCredentials({ prisma });
    expect(result.saved).toHaveLength(1);
    expect(result.saved[0]?.keyHint).toBe("••••9876");
    expect(JSON.stringify(result)).not.toContain("super-secret-encrypted-blob");
  });

  it("reports whether the vault or the env key is the one in use", async () => {
    const row = (enabled: boolean) => ({
      id: "cred-e2b",
      category: "sandbox",
      provider: "e2b",
      label: "E2B",
      ciphertext: "sealed",
      keyHint: "••••1234",
      enabled,
      isDefault: false,
      allowedModels: [],
      priority: 100,
      lastVerifiedAt: null,
      lastError: null,
      updatedAt: new Date("2026-12-16T00:00:00Z"),
    });
    const sourceOf = async (rows: ReturnType<typeof row>[]) => {
      const prisma = {
        deploymentCredential: { findMany: vi.fn().mockResolvedValue(rows) },
      } as unknown as PrismaClient;
      const result = await listAdminCredentials({ prisma });
      return result.providers.find((p) => p.provider === "e2b")?.activeSource;
    };
    vi.stubEnv("E2B_API_KEY", "e2b_from_env");
    try {
      expect(await sourceOf([row(true)])).toBe("vault");
      expect(await sourceOf([row(false)])).toBe("env");
      vi.stubEnv("E2B_API_KEY", "");
      expect(await sourceOf([row(false)])).toBe("none");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("updates SaaS mode and optional free-tier toggle", async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const prisma = {
      deploymentSettings: {
        upsert,
        findUnique: vi.fn().mockResolvedValue({
          saasMode: "hosted_only",
          freeTierEnabled: true,
          starterCreditCents: 300,
          starterRefreshMonthly: false,
          billingProvider: "test_billing",
          billingCurrency: "inr",
          defaultModelProvider: null,
          defaultModelId: null,
        }),
      },
    } as unknown as PrismaClient;

    const config = await updateAdminConfig(
      {
        prisma,
        billing: undefined,
        events: undefined as unknown as RouterDeps["events"],
        env: { signupsEnabled: "true" } as RouterDeps["env"],
      },
      actor,
      { saasMode: "hosted_only", freeTierEnabled: true, starterCreditCents: 300 },
    );
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(config.saasMode).toBe("hosted_only");
    expect(config.freeTierEnabled).toBe(true);
    expect(config.starterCreditCents).toBe(300);

    const readBack = await getAdminConfig({
      prisma,
      billing: undefined,
      env: { signupsEnabled: "true" } as RouterDeps["env"],
    });
    expect(readBack.billingCurrency).toBe("inr");
  });

  it("syncs active deployment default model when saving an enabled default AI credential", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const create = vi.fn().mockImplementation(async ({ data }) => ({
      ...data,
      lastError: null,
      updatedAt: new Date("2026-12-17T00:00:00Z"),
    }));
    const upsertSettings = vi.fn().mockResolvedValue({});
    const tx = {
      deploymentCredential: { updateMany, create },
      deploymentSettings: { upsert: upsertSettings },
      secretCleanup: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      deploymentCredential: { updateMany, create },
      deploymentSettings: { upsert: upsertSettings },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;
    const secrets = {
      put: vi.fn().mockResolvedValue({ ciphertext: "sealed-key-1", keyId: "k1" }),
      delete: vi.fn().mockResolvedValue(undefined),
      isRemote: vi.fn().mockReturnValue(false),
    };
    const publishSpaceChange = vi.fn();

    const saved = await upsertAdminCredential(
      {
        prisma,
        secrets: secrets as unknown as RouterDeps["secrets"],
        jobs: undefined as unknown as RouterDeps["jobs"],
        events: { publishSpaceChange } as unknown as RouterDeps["events"],
        modelConnectionFetch: vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        ) as unknown as RouterDeps["modelConnectionFetch"],
      },
      actor,
      {
        category: "ai_model",
        provider: "openai",
        label: "OpenAI Pool",
        secretValue: "sk-test-123456",
        enabled: true,
        isDefault: true,
        allowedModels: ["gpt-4o-mini"],
        defaultModelId: "gpt-4o",
        priority: 100,
      },
    );

    const encryptRecordId = secrets.put.mock.calls[0]?.[2]?.recordId;
    expect(encryptRecordId).toBeTruthy();
    expect(saved.id).toBe(encryptRecordId);
    expect(saved.isDefault).toBe(true);
    expect(upsertSettings).toHaveBeenCalledWith({
      where: { id: "default" },
      create: {
        id: "default",
        defaultModelProvider: "openai",
        defaultModelId: "gpt-4o",
      },
      update: {
        defaultModelProvider: "openai",
        defaultModelId: "gpt-4o",
      },
    });
  });

  it("verifies E2B sandbox credentials before saving them to the vault", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const create = vi.fn().mockImplementation(async ({ data }) => ({
      ...data,
      lastError: null,
      updatedAt: new Date("2026-12-17T00:00:00Z"),
    }));
    const tx = {
      deploymentCredential: { updateMany, create },
      secretCleanup: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      deploymentCredential: { updateMany, create },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;
    const secrets = {
      put: vi.fn().mockResolvedValue({ ciphertext: "sealed-e2b-1", keyId: "k1" }),
      delete: vi.fn().mockResolvedValue(undefined),
      isRemote: vi.fn().mockReturnValue(false),
    };
    const modelConnectionFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));

    await expect(
      upsertAdminCredential(
        {
          prisma,
          secrets: secrets as unknown as RouterDeps["secrets"],
          jobs: undefined as unknown as RouterDeps["jobs"],
          events: undefined as unknown as RouterDeps["events"],
          modelConnectionFetch:
            modelConnectionFetch as unknown as RouterDeps["modelConnectionFetch"],
        },
        actor,
        {
          category: "sandbox",
          provider: "e2b",
          label: "E2B Vault",
          secretValue: "e2b_wrong",
          enabled: true,
          isDefault: true,
          allowedModels: [],
          priority: 100,
        },
      ),
    ).rejects.toThrow("Invalid E2B API key");
    expect(create).not.toHaveBeenCalled();

    const saved = await upsertAdminCredential(
      {
        prisma,
        secrets: secrets as unknown as RouterDeps["secrets"],
        jobs: undefined as unknown as RouterDeps["jobs"],
        events: undefined as unknown as RouterDeps["events"],
        modelConnectionFetch: modelConnectionFetch as unknown as RouterDeps["modelConnectionFetch"],
      },
      actor,
      {
        category: "sandbox",
        provider: "e2b",
        label: "E2B Vault",
        secretValue: "e2b_good",
        enabled: true,
        isDefault: true,
        allowedModels: [],
        priority: 100,
      },
    );
    expect(saved.provider).toBe("e2b");
    expect(saved.category).toBe("sandbox");
    expect(create).toHaveBeenCalledOnce();
  });

  it("refreshes dynamic billing configuration when saving a billing credential", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...data,
      lastError: null,
      updatedAt: new Date("2026-12-17T00:00:00Z"),
    }));
    const upsertSettings = vi.fn(async () => ({}));
    const tx = {
      deploymentCredential: { updateMany: vi.fn(), create },
      secretCleanup: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      deploymentCredential: {
        updateMany: vi.fn(),
        create,
        findMany: vi.fn().mockResolvedValue([]),
      },
      deploymentSettings: { upsert: upsertSettings, findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;
    const secrets = {
      put: vi.fn().mockResolvedValue({ ciphertext: "sealed-rzp-1", keyId: "k1" }),
      load: vi.fn().mockResolvedValue(
        JSON.stringify({
          kind: "api_key",
          key: "rzp_test_1",
          secondary: "sec_1",
          webhookSecret: "whsec_1",
        }),
      ),
      delete: vi.fn().mockResolvedValue(undefined),
      isRemote: vi.fn().mockReturnValue(false),
    };
    const billingProvider = {
      describe: vi.fn().mockReturnValue({
        id: "razorpay",
        name: "Razorpay",
        capabilities: { trials: true, portal: false, modelCredits: true },
      }),
    } as unknown as BillingProvider;

    const saved = await upsertAdminCredential(
      {
        prisma,
        secrets: secrets as unknown as RouterDeps["secrets"],
        jobs: undefined as unknown as RouterDeps["jobs"],
        events: undefined as unknown as RouterDeps["events"],
        billingProvider,
      },
      actor,
      {
        category: "billing",
        provider: "razorpay",
        label: "Razorpay Live",
        secretValue: "rzp_test_1",
        secondarySecret: "sec_1",
        webhookSecret: "whsec_1",
        enabled: true,
        isDefault: true,
        allowedModels: [],
        priority: 10,
      },
    );

    expect(saved.category).toBe("billing");
    expect(upsertSettings).toHaveBeenCalledWith({
      where: { id: "default" },
      create: { id: "default", modelCreditsEnabled: true },
      update: { modelCreditsEnabled: true },
    });
  });

  it("rejects saving a new Razorpay credential without Key ID and Webhook secret", async () => {
    const prisma = {
      deploymentCredential: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaClient;
    await expect(
      upsertAdminCredential(
        {
          prisma,
          secrets: { put: vi.fn() } as unknown as RouterDeps["secrets"],
          jobs: undefined as unknown as RouterDeps["jobs"],
          events: undefined as unknown as RouterDeps["events"],
        },
        actor,
        {
          category: "billing",
          provider: "razorpay",
          label: "Razorpay Live",
          secretValue: "sec_only",
          enabled: true,
          isDefault: true,
          allowedModels: [],
          priority: 10,
        },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("grants a complimentary tier that applies to an unfunded credits wallet and returns the customer", async () => {
    const calls: string[] = [];
    const expiresAt = new Date(Date.now() + 30 * 86_400_000);
    const updateMode = vi.fn(async () => {
      calls.push("updateMode");
      return { count: 1 };
    });
    const createAudit = vi.fn();
    const prisma = {
      organization: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: "org-1" })
          .mockResolvedValueOnce({
            id: "org-1",
            name: "Comp Org",
            createdAt: new Date(),
            suspendedAt: null,
            suspendedReason: null,
            billing: null,
            modelCredits: {
              balanceMicros: 0n,
              byokFreeUntil: expiresAt,
              freeByokTiers: [{ tier: "pro", expiresAt }],
            },
            members: [{ user: { id: "owner-1", name: "Owner", email: "owner@example.test" } }],
            spaces: [],
            paymentRecords: [],
          }),
        findMany: vi.fn().mockResolvedValue([
          {
            id: "org-1",
            suspendedAt: null,
            billing: null,
            modelCredits: { byokFreeUntil: expiresAt, freeByokTiers: [{ tier: "pro", expiresAt }] },
          },
        ]),
      },
      deploymentSettings: {
        findUnique: vi.fn().mockResolvedValue({ saasMode: "byok", billingCurrency: "inr" }),
      },
      modelCreditAccount: {
        upsert: vi.fn(async () => {
          calls.push("upsert");
          return { organizationId: "org-1", mode: "credits", balanceMicros: 0n };
        }),
        updateMany: updateMode,
      },
      freeByokTier: { findUniqueOrThrow: vi.fn().mockResolvedValue({ expiresAt }) },
      billingAuditEvent: { create: createAudit },
      modelCreditEntry: {
        aggregate: vi.fn().mockResolvedValue({ _sum: { amountMicros: null } }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      $executeRaw: vi.fn(async () => {
        calls.push("extendFreeTier");
        return 1;
      }),
      user: {
        updateMany: vi.fn(async () => ({ count: 1 })),
        findUnique: vi.fn().mockResolvedValue({ locale: "en" }),
      },
      space: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    } as unknown as PrismaClient;
    Object.assign(prisma, {
      $transaction: vi.fn(async (fn: (tx: PrismaClient) => Promise<unknown>) => fn(prisma)),
    });

    const send = vi.fn(async () => undefined);
    const email: TransactionalEmailProvider = {
      describe: () => ({
        id: "offline-email",
        contractVersion: "1",
        adapterVersion: "1",
        capabilities: { transactional: true },
      }),
      send,
    };
    const customer = await setAdminCustomerPlan(
      {
        prisma,
        email,
        env: { webOrigin: "https://app.example.test" },
      },
      actor,
      {
        organizationId: "org-1",
        tier: "pro",
        freeMonths: 1,
        bonusCreditCents: 0,
      },
    );
    expect(calls.slice(0, 3)).toEqual(["upsert", "extendFreeTier", "updateMode"]);
    // Starter credits leave wallets in credits mode; a spent wallet still switches to own-key mode.
    expect(updateMode).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ OR: [{ mode: null }, { mode: "credits" }] }),
        data: { mode: "byok" },
      }),
    );
    expect(createAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: "admin_plan_grant",
          details: expect.objectContaining({ tier: "pro", expiresAt: expiresAt.toISOString() }),
        }),
      }),
    );
    expect(customer).toMatchObject({
      planStatus: "complimentary",
      planTier: "pro",
      compExpiresAt: expiresAt.toISOString(),
    });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "owner@example.test",
        subject: "Your Jeenora Desk plan is now Pro",
      }),
    );
  });

  it("refuses a plan save that grants nothing", async () => {
    await expect(
      setAdminCustomerPlan({ prisma: {} as PrismaClient }, actor, {
        organizationId: "org-1",
        tier: "pro",
        freeMonths: 0,
        bonusCreditCents: 0,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
