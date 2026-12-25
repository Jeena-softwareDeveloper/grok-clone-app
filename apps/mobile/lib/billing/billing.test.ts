import type { BillingStatus } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { currentPlan, planEndsAt } from "./billing";

function status(overrides: Partial<BillingStatus> = {}): BillingStatus {
  return {
    access: false,
    funding: null,
    byokPriceCents: 1000,
    byokFreeUntil: null,
    canManage: true,
    trialAvailable: true,
    trialDays: 7,
    state: "none",
    price: null,
    seats: 1,
    trialEndsAt: null,
    currentPeriodEndsAt: null,
    cancelAtPeriodEnd: false,
    hasCustomer: false,
    ...overrides,
  };
}

describe("plan end", () => {
  it("is the trial end while trialing", () => {
    const trialEndsAt = "2026-11-03T00:00:00.000Z";
    expect(planEndsAt(status({ state: "trialing", trialEndsAt }))).toBe(trialEndsAt);
  });

  it("is the period end only once the renewal is canceled", () => {
    const currentPeriodEndsAt = "2026-11-27T00:00:00.000Z";
    expect(planEndsAt(status({ state: "active", currentPeriodEndsAt }))).toBeNull();
    expect(
      planEndsAt(status({ state: "active", currentPeriodEndsAt, cancelAtPeriodEnd: true })),
    ).toBe(currentPeriodEndsAt);
  });
});

describe("current plan", () => {
  it("is only a plan the organization can run bots on", () => {
    expect(currentPlan(status({ funding: "byok" }))).toBeNull();
    expect(currentPlan(status({ access: true, funding: "byok" }))).toBe("byok");
    expect(currentPlan(status({ access: true, funding: "credits" }))).toBe("credits");
  });
});
