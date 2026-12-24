import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { assertCanCreateBotInSpace, assertCanCreateOrganization } from "./workspace-mode.js";

function hostedDeps(options: {
  byokTier?: string | null;
  billingStatus?: string | null;
  activeBots?: number;
}) {
  const prisma = {
    deploymentSettings: {
      findUnique: vi.fn().mockResolvedValue({ saasMode: "hosted_only" }),
    },
    space: {
      findUnique: vi.fn().mockResolvedValue({ organizationId: "org-1" }),
    },
    member: {
      findMany: vi.fn().mockResolvedValue([{ organizationId: "org-1" }]),
      findUnique: vi.fn().mockResolvedValue({ role: "owner" }),
    },
    organization: {
      findFirst: vi.fn().mockResolvedValue({
        id: "org-1",
        name: "Personal",
        workspaceMode: "single",
        maxWorkers: 1,
        suspendedAt: null,
        billing: options.billingStatus
          ? {
              status: options.billingStatus,
              byokTier: options.byokTier ?? null,
              creditAmountCents: null,
              seats: 1,
            }
          : null,
        modelCredits: null,
      }),
    },
    bot: {
      count: vi.fn().mockResolvedValue(options.activeBots ?? 0),
    },
  } as unknown as PrismaClient;

  return {
    prisma,
    billing: {} as never,
    env: { adminEmails: [] },
  };
}

describe("plan-based organization and bot limits", () => {
  it("blocks organization creation on Base and unlocks on Pro and Max", async () => {
    await expect(
      assertCanCreateOrganization(
        hostedDeps({ byokTier: "standard", billingStatus: "active" }),
        "user-1",
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Upgrade to Pro or Max to create organizations.",
    });

    await expect(
      assertCanCreateOrganization(
        hostedDeps({ byokTier: "pro", billingStatus: "active" }),
        "user-1",
      ),
    ).resolves.toBeUndefined();

    await expect(
      assertCanCreateOrganization(
        hostedDeps({ byokTier: "max", billingStatus: "active" }),
        "user-1",
      ),
    ).resolves.toBeUndefined();
  });

  it("allows the first bot on Base, blocks a second bot, and unlocks on Pro", async () => {
    const actor = { userId: "user-1", spaceId: "space-1" };

    await expect(
      assertCanCreateBotInSpace(
        hostedDeps({ byokTier: "standard", billingStatus: "active", activeBots: 0 }),
        actor,
      ),
    ).resolves.toBeUndefined();

    await expect(
      assertCanCreateBotInSpace(
        hostedDeps({ byokTier: "standard", billingStatus: "active", activeBots: 1 }),
        actor,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Upgrade to Pro or Max to create more bots.",
    });

    await expect(
      assertCanCreateBotInSpace(
        hostedDeps({ byokTier: "pro", billingStatus: "active", activeBots: 3 }),
        actor,
      ),
    ).resolves.toBeUndefined();
  });
});
