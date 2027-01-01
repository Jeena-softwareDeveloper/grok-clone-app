import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { setAdminCustomerSuspended } from "./customers.js";

describe("setAdminCustomerSuspended", () => {
  it("cancels running work when an organization is suspended", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const prisma = {
      organization: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      space: { findMany },
    } as unknown as PrismaClient;
    const events = {
      notify: vi.fn(),
      publishSpaceChange: vi.fn(),
    } as unknown as ThreadEvents;

    await expect(
      setAdminCustomerSuspended(
        { prisma, events },
        { userId: "admin-1", spaceId: "space-1" },
        { organizationId: "org-1", suspended: true },
      ),
    ).resolves.toEqual({ ok: true });
    expect(findMany).toHaveBeenCalledWith({
      where: { organizationId: "org-1" },
      select: { id: true },
    });
  });
});
