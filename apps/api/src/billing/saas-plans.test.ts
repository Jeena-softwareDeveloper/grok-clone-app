import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import {
  assertSpaceOrganizationNotSuspended,
  assertTopUpAmount,
  SUSPENDED_ORGANIZATION_MESSAGE,
  seedDefaultSaasPlans,
} from "./saas-plans.js";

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
