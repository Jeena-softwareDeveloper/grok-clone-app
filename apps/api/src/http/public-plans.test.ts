import { describe, expect, it } from "vitest";
import { publicPlan } from "./public-plans.js";

describe("publicPlan", () => {
  it("drops provider plan ids from the public plan list", () => {
    const plan = publicPlan({
      id: "pro",
      name: "Pro",
      description: "Organizations",
      kind: "subscription",
      currency: "inr",
      monthlyPriceMinor: 1000,
      annualPriceMinor: 499000,
      includedCreditCents: 0,
      includedPlatformTokens: 20000,
      computerAllowanceCents: 0,
      computerSize: "standard",
      providerPlanMonthlyId: "plan_secret",
      providerPlanAnnualId: "plan_secret_year",
      features: ["Extra bots", "20,000 tokens / month"],
      sortOrder: 1,
      active: true,
      isDefaultStarter: false,
    });
    expect(plan).toEqual({
      id: "pro",
      name: "Pro",
      description: "Organizations",
      kind: "subscription",
      currency: "inr",
      monthlyPriceMinor: 1000,
      annualPriceMinor: 499000,
      computerSize: "standard",
      features: ["Extra bots"],
      isDefaultStarter: false,
    });
    expect(plan).not.toHaveProperty("providerPlanMonthlyId");
    expect(plan).not.toHaveProperty("includedPlatformTokens");
  });
});
