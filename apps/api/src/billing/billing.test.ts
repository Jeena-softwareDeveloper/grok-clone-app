import type { BillingProvider } from "@rakazo/adapter-kit";
import { BillingPaymentNotCompletedError } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { handleRpcError } from "../rpc-errors.js";
import { createBillingService, isBillingConfigured } from "./billing.js";
import { trialOutcome } from "./trial-outcome.js";

const actor: Actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "user@rakazo.test",
  isDeploymentOwner: false,
};
const price = { amount: 1000, currency: "usd", interval: "month" as const, intervalCount: 1 };

function service(getPrice: BillingProvider["getPrice"], role = "owner") {
  const prisma = {
    space: {
      findUnique: vi.fn().mockResolvedValue({ organizationId: "org-1" }),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    member: {
      findUnique: vi.fn().mockResolvedValue({ role }),
      count: vi.fn().mockResolvedValue(3),
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([{ userId: "owner-1", role: "owner" }]),
    },
    billingAccount: { findUnique: vi.fn().mockResolvedValue(null) },
    deploymentSettings: { findUnique: vi.fn().mockResolvedValue(null) },
    user: { findUnique: vi.fn().mockResolvedValue({ billingTrialUsedAt: null }) },
    deploymentSettings: { findUnique: vi.fn().mockResolvedValue({ saasMode: "byok" }) },
  } as unknown as PrismaClient;
  const provider = {
    describe: () => ({ capabilities: { trials: true, portal: true } }),
    getPrice: vi.fn(getPrice),
    endTrial: vi.fn(),
  } as unknown as BillingProvider;
  return {
    provider,
    prisma,
    billing: createBillingService({ prisma, provider, webOrigin: "https://app.example.com" }),
  };
}

describe("billing status", () => {
  it("reads the price once and reuses it", async () => {
    const { billing, provider } = service(async () => price);
    await expect(billing.status(actor)).resolves.toMatchObject({ price, seats: 3 });
    await billing.status(actor);
    expect(provider.getPrice).toHaveBeenCalledTimes(1);
  });

  it("still answers when the price cannot be read", async () => {
    const { billing } = service(async () => {
      throw new Error("provider unavailable");
    });
    await expect(billing.status(actor)).resolves.toMatchObject({ price: null, access: false });
  });

  it("refuses checkout, portal, and ending the trial for non-owners", async () => {
    const { billing, provider } = service(async () => price, "member");
    await expect(billing.checkout(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(billing.portal(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(billing.endTrial(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(provider.endTrial).not.toHaveBeenCalled();
  });

  it("answers payment required when the card is not charged", async () => {
    const { billing, provider, prisma } = service(async () => price);
    vi.mocked(prisma.billingAccount.findUnique).mockResolvedValue({
      organizationId: "org-1",
      customerId: "cus-1",
      subscriptionId: "sub-1",
      status: "active",
      cancelAtPeriodEnd: false,
      byokTier: "standard",
      byokInterval: "month",
      byokPriceCents: 1500,
      creditAmountCents: null,
    } as never);
    Object.assign(prisma, {
      billingAccount: {
        ...prisma.billingAccount,
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        upsert: vi.fn().mockResolvedValue({}),
      },
      $queryRaw: vi.fn().mockResolvedValue([{ fence: 1n }]),
      $executeRaw: vi.fn().mockResolvedValue(0),
      $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) => run(prisma)),
    });
    const declined = new BillingPaymentNotCompletedError();
    Object.assign(provider, {
      getCustomerSubscription: vi.fn().mockResolvedValue(null),
      changeByokPlan: vi.fn().mockRejectedValue(declined),
    });
    vi.mocked(provider.endTrial!).mockRejectedValue(declined);
    await expect(billing.endTrial(actor)).rejects.toBe(declined);
    await expect(billing.changeTier(actor, "pro")).rejects.toBe(declined);
    expect(() => handleRpcError(declined, ["billing", "changeTier"])).toThrow(
      expect.objectContaining({
        code: "PAYMENT_REQUIRED",
        status: 402,
        message: declined.message,
        cause: declined,
      }),
    );
  });
});

describe("hosted legacy checkout", () => {
  it("refuses checkout, funding selection and credit purchases in hosted mode", async () => {
    const prisma = {
      deploymentSettings: {
        findUnique: vi.fn().mockResolvedValue({ saasMode: "hosted_only" }),
      },
    } as unknown as PrismaClient;
    const provider = {
      describe: () => ({ capabilities: { modelCredits: true } }),
      createCreditCheckout: vi.fn(),
      createCheckout: vi.fn(),
    } as unknown as BillingProvider;
    const billing = createBillingService({
      prisma,
      provider,
      webOrigin: "https://app.example.com",
    });
    await expect(billing.checkout(actor)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Use a plan checkout for this hosted deployment",
    });
    await expect(billing.selectFunding(actor, "credits")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      billing.purchaseCredits(actor, { amountCents: 2000, monthly: false }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(provider.createCreditCheckout).not.toHaveBeenCalled();
    expect(provider.createCheckout).not.toHaveBeenCalled();
  });
});

describe("model credit checkout", () => {
  it("calls the provider without holding a database transaction", async () => {
    let openTransactions = 0;
    const account = { organizationId: "org-1", customerId: "cus-1" };
    const prisma = {
      space: {
        findUnique: vi.fn().mockResolvedValue({ organizationId: "org-1" }),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      member: {
        findUnique: vi.fn().mockResolvedValue({ role: "owner" }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      billingAccount: {
        findUnique: vi.fn().mockResolvedValue(account),
        findFirst: vi.fn().mockResolvedValue({ organizationId: "org-1" }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      modelCreditAccount: {
        upsert: vi.fn().mockResolvedValue({ organizationId: "org-1" }),
        update: vi.fn().mockResolvedValue({}),
      },
      // The checkout lease's take, check and release, and the claim's lock.
      $queryRaw: vi.fn().mockResolvedValue([{ fence: 1n }]),
      $executeRaw: vi.fn().mockResolvedValue(0),
      $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) => {
        openTransactions++;
        try {
          return await run(prisma);
        } finally {
          openTransactions--;
        }
      }),
    };
    const provider = {
      describe: () => ({ capabilities: { modelCredits: true } }),
      createCreditCheckout: vi.fn(async () => {
        expect(openTransactions).toBe(0);
        return { url: "https://checkout.example.com" };
      }),
    } as unknown as BillingProvider;
    const billing = createBillingService({
      prisma: prisma as unknown as PrismaClient,
      provider,
      webOrigin: "https://app.example.com",
    });
    for (const monthly of [true, false]) {
      await expect(billing.purchaseCredits(actor, { amountCents: 2000, monthly })).resolves.toEqual(
        { url: "https://checkout.example.com" },
      );
    }
    expect(provider.createCreditCheckout).toHaveBeenCalledTimes(2);
  });
});

describe("trial outcome", () => {
  const trialEndsAt = new Date("2030-01-08T00:00:00Z");
  const trialing = { status: "trialing", trialEndsAt, paidAt: null };
  const chargePending = { status: "active", trialEndsAt, paidAt: null };
  const paidAt = new Date("2030-01-08T01:00:00Z");

  it("waits for the first charge instead of counting an active subscription as paid", () => {
    expect(trialOutcome(trialing, { status: "trialing" })).toBeNull();
    expect(trialOutcome(trialing, { status: "active" })).toBeNull();
    expect(trialOutcome(chargePending, { status: "active" })).toBeNull();
    expect(trialOutcome(trialing, { status: "active", paidAt })).toBe("paid");
    expect(trialOutcome(chargePending, { status: "active", paidAt })).toBe("paid");
  });

  it("ends unconverted when the first charge fails, apart from a trial that stopped", () => {
    expect(trialOutcome(chargePending, { status: "past_due" })).toBe("payment_failed");
    expect(trialOutcome(trialing, { status: "incomplete" })).toBe("payment_failed");
    expect(trialOutcome(trialing, { status: "canceled" })).toBe("cancelled");
  });

  it("recovers, without ending the trial again, when a failed first charge is paid later", () => {
    const overdue = { status: "past_due", trialEndsAt, paidAt: null };
    expect(trialOutcome(overdue, { status: "past_due" })).toBeNull();
    expect(trialOutcome(overdue, { status: "canceled" })).toBeNull();
    expect(trialOutcome(overdue, { status: "active", paidAt })).toBe("recovered");
  });

  it("reports nothing once the trial's end is recorded", () => {
    expect(
      trialOutcome({ status: "active", trialEndsAt, paidAt }, { status: "past_due" }),
    ).toBeNull();
    expect(
      trialOutcome({ status: "past_due", trialEndsAt, paidAt }, { status: "active", paidAt }),
    ).toBeNull();
    expect(
      trialOutcome({ status: "active", trialEndsAt: null, paidAt: null }, { status: "canceled" }),
    ).toBeNull();
  });
});

describe("unconfigured dynamic billing provider", () => {
  it("reports unconfigured capability and grants access from credit balance without calling getPrice", async () => {
    const getPrice = vi.fn().mockRejectedValue(new Error("Billing provider is not configured"));
    const provider = {
      describe: () => ({ id: "unconfigured", capabilities: { trials: false, portal: false } }),
      getPrice,
    } as unknown as BillingProvider;
    const prisma = {
      space: {
        findUnique: vi.fn().mockResolvedValue({ organizationId: "org-1" }),
      },
      member: {
        findUnique: vi.fn().mockResolvedValue({ role: "owner" }),
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([{ userId: "owner-1", role: "owner" }]),
      },
      organization: {
        findUnique: vi.fn().mockResolvedValue({ suspendedAt: null }),
      },
      deploymentSettings: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      modelCreditAccount: {
        upsert: vi.fn().mockResolvedValue({
          organizationId: "org-1",
          mode: null,
          balanceMicros: 5_000_000n,
          byokFreeUntil: null,
          freeByokTiers: [],
        }),
        findUnique: vi.fn().mockResolvedValue({
          organizationId: "org-1",
          mode: null,
          balanceMicros: 5_000_000n,
          byokFreeUntil: null,
          freeByokTiers: [],
        }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          organizationId: "org-1",
          mode: null,
          balanceMicros: 5_000_000n,
          byokFreeUntil: null,
          freeByokTiers: [],
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      modelCreditLot: {
        findMany: vi.fn().mockResolvedValue([]),
        aggregate: vi.fn().mockResolvedValue({ _sum: { availableMicros: null } }),
      },
      modelCreditEntry: {
        aggregate: vi.fn().mockResolvedValue({ _sum: { amountMicros: 0n } }),
      },
      billingAccount: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      saasPlan: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({ byokTrialUsedAt: null }),
      },
      referral: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) => run(prisma)),
    } as unknown as PrismaClient;

    const billing = createBillingService({
      prisma,
      provider,
      webOrigin: "https://app.example.com",
    });
    expect(billing.configured).toBe(false);
    expect(billing.providerId).toBeUndefined();
    expect(isBillingConfigured(billing)).toBe(false);
    expect(
      isBillingConfigured({ status: vi.fn() } as unknown as ReturnType<
        typeof createBillingService
      >),
    ).toBe(true);

    const status = await billing.status(actor);
    expect(status.access).toBe(true);
    expect(status.funding).toBe("credits");
    expect(status.balanceUsd).toBe(5);
    expect(status.creditPurchasesEnabled).toBe(false);
    expect(getPrice).not.toHaveBeenCalled();
  });
});
