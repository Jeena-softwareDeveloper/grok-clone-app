import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import {
  assertSpaceOrganizationNotSuspended,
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
  it("writes Pro and Max when the deployment has no plans", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const prisma = {
      saasPlan: {
        count: vi.fn().mockResolvedValue(0),
        createMany,
      },
    } as unknown as PrismaClient;

    await seedDefaultSaasPlans(prisma, "inr");

    expect(createMany).toHaveBeenCalledOnce();
    expect(createMany.mock.calls[0]?.[0].data.map((plan: { id: string }) => plan.id)).toEqual([
      "pro",
      "max",
    ]);
  });

  it("leaves existing plans unchanged", async () => {
    const createMany = vi.fn();
    const prisma = {
      saasPlan: {
        count: vi.fn().mockResolvedValue(1),
        createMany,
      },
    } as unknown as PrismaClient;

    await seedDefaultSaasPlans(prisma, "inr");

    expect(createMany).not.toHaveBeenCalled();
  });
});
