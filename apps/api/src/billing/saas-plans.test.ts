import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import {
  assertSpaceOrganizationNotSuspended,
  SUSPENDED_ORGANIZATION_MESSAGE,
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
