import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { resolveOrganizationPlanCapabilities } from "./workspace-mode.js";

function hostedDeps(options: { byokTier: string; activeBots?: number; ownedTier?: string }) {
  const organization = (id: string, byokTier: string) => ({
    id,
    suspendedAt: null,
    billing: { status: "active", subscriptionId: `sub-${id}`, byokTier, creditAmountCents: null },
    modelCredits: null,
  });
  const organizations = [
    organization("org-1", options.byokTier),
    ...(options.ownedTier ? [organization("org-2", options.ownedTier)] : []),
  ];
  const prisma = {
    deploymentSettings: {
      findUnique: vi.fn().mockResolvedValue({ saasMode: "hosted_only" }),
    },
    member: {
      findMany: vi
        .fn()
        .mockResolvedValue(
          options.ownedTier
            ? [{ organizationId: "org-2", role: "owner" }]
            : [{ organizationId: "org-1", role: "owner" }],
        ),
    },
    organization: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        organizations.filter((org) => where.id.in.includes(org.id)),
      ),
    },
    billingPaymentRecord: { findMany: vi.fn().mockResolvedValue([]) },
    saasPlan: { findMany: vi.fn().mockResolvedValue([]) },
    bot: { count: vi.fn().mockResolvedValue(options.activeBots ?? 0) },
  } as unknown as PrismaClient;

  return { prisma, billing: {} as never, env: { adminEmails: [] } };
}

const capabilities = (options: Parameters<typeof hostedDeps>[0]) =>
  resolveOrganizationPlanCapabilities(hostedDeps(options), {
    userId: "user-1",
    organizationId: "org-1",
  });

describe("resolveOrganizationPlanCapabilities", () => {
  it("holds Base to one bot across the organization and unlocks Pro", async () => {
    expect(await capabilities({ byokTier: "standard", activeBots: 0 })).toMatchObject({
      singleBotOnly: true,
      botLimitReached: false,
      canCreateOrganizations: false,
    });
    expect(await capabilities({ byokTier: "standard", activeBots: 1 })).toMatchObject({
      botLimitReached: true,
    });
    expect(await capabilities({ byokTier: "pro", activeBots: 3 })).toMatchObject({
      planTier: "pro",
      singleBotOnly: false,
      botLimitReached: false,
      canCreateOrganizations: true,
    });
  });

  it("allows new organizations from an owned organization's plan", async () => {
    expect(await capabilities({ byokTier: "standard", ownedTier: "max" })).toMatchObject({
      singleBotOnly: true,
      canCreateOrganizations: true,
    });
    expect(await capabilities({ byokTier: "pro", ownedTier: "standard" })).toMatchObject({
      singleBotOnly: false,
      canCreateOrganizations: false,
    });
  });
});
