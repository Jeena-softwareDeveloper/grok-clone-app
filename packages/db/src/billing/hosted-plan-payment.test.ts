import { describe, expect, it } from "vitest";
import type { HostedPlanRef } from "./hosted-plan-payment.js";
import { hostedPlanForPayment, prepaidPlanPeriod } from "./hosted-plan-payment.js";

const pro: HostedPlanRef = {
  id: "pro",
  name: "Pro",
  kind: "subscription",
  monthlyPriceMinor: 1_000,
  annualPriceMinor: 10_000,
};

const credits: HostedPlanRef = {
  id: "pack",
  name: "Credits",
  kind: "credit_pack",
  monthlyPriceMinor: 300,
  annualPriceMinor: null,
};

const paidAt = new Date("2026-12-01T00:00:00.000Z");

describe("hostedPlanForPayment", () => {
  it("treats a credit_pack payment with a Pro planId as a plan payment", () => {
    expect(
      hostedPlanForPayment(
        {
          kind: "credit_pack",
          planId: "pro",
          amountMinor: 1_000,
          status: "captured",
          createdAt: paidAt,
        },
        [pro, credits],
      ),
    ).toEqual(pro);
  });

  it("keeps a custom credit amount as extra credits even when it equals a plan price", () => {
    expect(
      hostedPlanForPayment(
        {
          kind: "credit_pack",
          planId: null,
          amountMinor: 1_000,
          status: "captured",
          createdAt: paidAt,
        },
        [pro, credits],
      ),
    ).toBeNull();
  });

  it("leaves a credit pack payment as extra credits", () => {
    expect(
      hostedPlanForPayment(
        {
          kind: "credit_pack",
          planId: "pack",
          amountMinor: 300,
          status: "captured",
          createdAt: paidAt,
        },
        [pro, credits],
      ),
    ).toBeNull();
  });
});

describe("prepaidPlanPeriod", () => {
  it("keeps a monthly period open for 31 days from payment", () => {
    const period = prepaidPlanPeriod(
      {
        kind: "credit_pack",
        planId: "pro",
        amountMinor: 1_000,
        status: "captured",
        createdAt: paidAt,
      },
      pro,
      new Date("2026-12-20T00:00:00.000Z"),
    );
    expect(period?.yearly).toBe(false);
    expect(period?.end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});
