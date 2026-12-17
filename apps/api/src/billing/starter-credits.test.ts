import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { ensureStarterCreditsIfEnabled } from "./starter-credits.js";

describe("ensureStarterCreditsIfEnabled", () => {
  it("does nothing when freeTierEnabled is false", async () => {
    const findEntry = vi.fn();
    const prisma = {
      deploymentSettings: {
        findUnique: vi.fn().mockResolvedValue({
          saasMode: "hosted_only",
          freeTierEnabled: false,
          starterCreditCents: 500,
          starterRefreshMonthly: false,
        }),
      },
      modelCreditEntry: { findUnique: findEntry },
    } as unknown as PrismaClient;

    await expect(ensureStarterCreditsIfEnabled(prisma, "org-1")).resolves.toBe(false);
    expect(findEntry).not.toHaveBeenCalled();
  });

  it("skips granting when the starter credit source already exists", async () => {
    const tx = vi.fn();
    const prisma = {
      deploymentSettings: {
        findUnique: vi.fn().mockResolvedValue({
          saasMode: "hosted_only",
          freeTierEnabled: true,
          starterCreditCents: 200,
          starterRefreshMonthly: true,
        }),
      },
      modelCreditEntry: {
        findUnique: vi.fn().mockResolvedValue({ id: "entry-1" }),
      },
      $transaction: tx,
    } as unknown as PrismaClient;

    const result = await ensureStarterCreditsIfEnabled(
      prisma,
      "org-1",
      new Date("2026-12-16T00:00:00Z"),
    );
    expect(result).toBe(false);
    expect(prisma.modelCreditEntry.findUnique).toHaveBeenCalledWith({
      where: { source: "purchase:starter:org-1:2026-12" },
      select: { id: true },
    });
    expect(tx).not.toHaveBeenCalled();
  });
});
