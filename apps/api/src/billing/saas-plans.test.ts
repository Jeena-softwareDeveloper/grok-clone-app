import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import {
  assertPlanCheckoutAllowed,
  assertSpaceOrganizationNotSuspended,
  assertTopUpAmount,
  listActiveSaasPlans,
  resolvePlanPriceMinor,
  SUSPENDED_ORGANIZATION_MESSAGE,
  seedDefaultSaasPlans,
  selfHostedCreditPurchases,
  syncCustomerPaymentRecords,
} from "./saas-plans.js";

describe("selfHostedCreditPurchases", () => {
  const provider = {
    listCreditPurchases: vi.fn().mockResolvedValue([{ id: "pay_1", amountCents: 4_000 }]),
  };
  const deployment = (saasMode: string) =>
    ({
      deploymentSettings: { findUnique: vi.fn().mockResolvedValue({ saasMode }) },
    }) as unknown as PrismaClient;

  it("leaves hosted rupee payments to the token grant instead of crediting paise as cents", async () => {
    await expect(
      selfHostedCreditPurchases(deployment("hosted_only"), provider, "cust_1"),
    ).resolves.toEqual([]);
  });

  it("credits purchases at face value outside hosted mode", async () => {
    await expect(selfHostedCreditPurchases(deployment("off"), provider, "cust_1")).resolves.toEqual(
      [{ id: "pay_1", amountCents: 4_000 }],
    );
  });
});

describe("assertSpaceOrganizationNotSuspended", () => {
  it("allows work when the organization is active", async () => {
    const prisma = {
      space: {
        findUnique: vi.fn().mockResolvedValue({ organization: { suspendedAt: null } }),
      },
    } as unknown as PrismaClient;

    await expect(assertSpaceOrganizationNotSuspended(prisma, "space-1")).resolves.toBeUndefined();
  });

  it("refuses work when the organization is suspended", async () => {
    const prisma = {
      space: {
        findUnique: vi.fn().mockResolvedValue({
          organization: { suspendedAt: new Date("2026-12-17T00:00:00Z") },
        }),
      },
    } as unknown as PrismaClient;

    await expect(assertSpaceOrganizationNotSuspended(prisma, "space-1")).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: SUSPENDED_ORGANIZATION_MESSAGE,
    });
  });
});

describe("seedDefaultSaasPlans", () => {
  it("writes Base, Credits, Pro and Max when the deployment has no plans", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 4 });
    const prisma = {
      saasPlan: {
        findMany: vi.fn().mockResolvedValue([]),
        createMany,
      },
    } as unknown as PrismaClient;

    await seedDefaultSaasPlans(prisma, "inr");

    expect(createMany).toHaveBeenCalledOnce();
    expect(createMany.mock.calls[0]?.[0].data.map((plan: { id: string }) => plan.id)).toEqual([
      "base",
      "credits",
      "pro",
      "max",
    ]);
    const created = createMany.mock.calls[0]?.[0].data as { id: string; active: boolean }[];
    expect(created.filter((plan) => plan.id === "base" || plan.id === "credits")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "base", active: false }),
        expect.objectContaining({ id: "credits", active: false }),
      ]),
    );
  });

  it("adds missing fixed plans and leaves existing plans unchanged", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const prisma = {
      saasPlan: {
        findMany: vi.fn().mockResolvedValue([{ id: "pro" }, { id: "max" }]),
        createMany,
      },
    } as unknown as PrismaClient;

    await seedDefaultSaasPlans(prisma, "inr");

    expect(createMany.mock.calls[0]?.[0].data.map((plan: { id: string }) => plan.id)).toEqual([
      "base",
      "credits",
    ]);
  });

  it("writes nothing when all fixed plans exist", async () => {
    const createMany = vi.fn();
    const prisma = {
      saasPlan: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: "base" }, { id: "credits" }, { id: "pro" }, { id: "max" }]),
        createMany,
      },
    } as unknown as PrismaClient;

    await seedDefaultSaasPlans(prisma, "inr");

    expect(createMany).not.toHaveBeenCalled();
  });
});

describe("resolvePlanPriceMinor", () => {
  const plan = {
    monthlyPriceMinor: 49_900,
    annualPriceMinor: 499_000,
  };

  it("uses the yearly price for a yearly checkout", () => {
    expect(resolvePlanPriceMinor(plan as never, "year")).toBe(499_000);
  });

  it("rejects a yearly checkout when the plan has no yearly price", () => {
    expect(() =>
      resolvePlanPriceMinor({ ...plan, annualPriceMinor: null } as never, "year"),
    ).toThrow("This plan has no yearly price");
  });
});

describe("assertPlanCheckoutAllowed", () => {
  const hostedPlans = [
    {
      id: "pro",
      name: "Pro",
      kind: "subscription",
      monthlyPriceMinor: 49_900,
      annualPriceMinor: 499_000,
    },
    {
      id: "max",
      name: "Max",
      kind: "subscription",
      monthlyPriceMinor: 149_900,
      annualPriceMinor: 1_499_000,
    },
  ];

  const prismaFor = (activePlanId: string | null) =>
    ({
      organization: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "org-1",
            suspendedAt: null,
            billing: null,
            modelCredits: null,
          },
        ]),
      },
      deploymentSettings: {
        findUnique: vi.fn().mockResolvedValue({ saasMode: "hosted_only" }),
      },
      billingPaymentRecord: {
        findMany: vi.fn().mockResolvedValue(
          activePlanId
            ? [
                {
                  organizationId: "org-1",
                  planId: activePlanId,
                  kind: "subscription",
                  amountMinor: 49_900,
                  refundedMinor: 0,
                  status: "captured",
                  createdAt: new Date(),
                  providerPaymentId: "pay_1",
                  metadata: { interval: "month" },
                },
              ]
            : [],
        ),
      },
      saasPlan: {
        findMany: vi.fn().mockResolvedValue(hostedPlans),
      },
    }) as unknown as PrismaClient;

  it("refuses a different subscription while a hosted plan is active", async () => {
    await expect(
      assertPlanCheckoutAllowed(prismaFor("pro"), "org-1", { id: "max", kind: "subscription" }),
    ).rejects.toMatchObject({ code: "CONFLICT", message: "Already subscribed" });
  });

  it("still allows adding credits on an active plan", async () => {
    await expect(
      assertPlanCheckoutAllowed(prismaFor("pro"), "org-1", { id: "credits", kind: "credit_pack" }),
    ).resolves.toBeUndefined();
  });

  it("still requires an active plan before adding credits", async () => {
    await expect(
      assertPlanCheckoutAllowed(prismaFor(null), "org-1", { id: "credits", kind: "credit_pack" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Subscribe to a plan before adding credits",
    });
  });
});

describe("syncCustomerPaymentRecords", () => {
  it("fails when the provider cannot list this customer's payments", async () => {
    const provider = {
      describe: () => ({
        id: "razorpay",
        contractVersion: "1",
        adapterVersion: "0.1.0",
        capabilities: { trials: false, portal: false },
      }),
      listCustomerPayments: vi.fn().mockRejectedValue(new Error("razorpay unavailable")),
      cancelCustomerSubscriptions: vi.fn(),
    };
    await expect(
      syncCustomerPaymentRecords({} as PrismaClient, provider, "cust_1", "org-1"),
    ).rejects.toThrow("razorpay unavailable");
  });
});

describe("listActiveSaasPlans", () => {
  it("returns no plans when every stored plan is turned off", async () => {
    const prisma = {
      saasPlan: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ id: "base" }, { id: "credits" }, { id: "pro" }, { id: "max" }])
          .mockResolvedValueOnce([]),
        createMany: vi.fn(),
        count: vi.fn().mockResolvedValue(4),
      },
    } as unknown as PrismaClient;

    await expect(listActiveSaasPlans(prisma, "inr")).resolves.toEqual([]);
  });
});

describe("assertTopUpAmount", () => {
  it("rejects INR top-ups below ₹299 and accepts presets", () => {
    expect(() => assertTopUpAmount(300, "inr")).toThrow();
    expect(() => assertTopUpAmount(29_800, "inr")).toThrow();
    expect(() => assertTopUpAmount(29_900, "inr")).not.toThrow();
    expect(() => assertTopUpAmount(199_900, "inr")).not.toThrow();
  });

  it("rejects USD top-ups below $5 and accepts presets", () => {
    expect(() => assertTopUpAmount(300, "usd")).toThrow();
    expect(() => assertTopUpAmount(500, "usd")).not.toThrow();
  });
});
