import { describe, expect, it } from "vitest";
import { assertAdminPlan } from "./plans.js";

const plan = {
  id: "pro",
  name: "Pro",
  kind: "subscription" as const,
  currency: "inr",
  monthlyPriceMinor: 49900,
  includedCreditCents: 0,
  includedPlatformTokens: 20_000,
  computerAllowanceCents: 0,
  computerSize: "standard" as const,
  features: [],
  sortOrder: 10,
  active: true,
  isDefaultStarter: false,
};

describe("assertAdminPlan", () => {
  it("refuses a subscription with no price or tokens", () => {
    expect(() => assertAdminPlan({ ...plan, monthlyPriceMinor: 0 })).toThrow(
      /monthly price greater than zero/,
    );
    expect(() => assertAdminPlan({ ...plan, includedPlatformTokens: 0 })).toThrow(
      /included tokens greater than zero/,
    );
  });

  it("accepts a subscription with a monthly price and included tokens", () => {
    expect(() => assertAdminPlan(plan)).not.toThrow();
  });

  it("accepts a hidden offer with no price or tokens", () => {
    expect(() =>
      assertAdminPlan({
        ...plan,
        active: false,
        monthlyPriceMinor: 0,
        includedPlatformTokens: 0,
      }),
    ).not.toThrow();
  });

  it("refuses a negative price or token amount even when the plan is hidden", () => {
    expect(() => assertAdminPlan({ ...plan, active: false, monthlyPriceMinor: -100 })).toThrow(
      /cannot be negative/,
    );
    expect(() => assertAdminPlan({ ...plan, annualPriceMinor: -100 })).toThrow(
      /cannot be negative/,
    );
    expect(() => assertAdminPlan({ ...plan, annualPriceMinor: 0 })).toThrow(
      /annual price greater than zero/,
    );
    expect(() => assertAdminPlan({ ...plan, active: false, includedPlatformTokens: -1 })).toThrow(
      /cannot be negative/,
    );
  });
});
