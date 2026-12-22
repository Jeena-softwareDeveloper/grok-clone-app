import {
  currencyToMicros,
  DEFAULT_PLATFORM_TOKEN_RATES,
  microsToCurrency,
  quoteTopUpTokens,
  usdToCurrencyRate,
} from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import type { PlatformTokenRateVersion } from "./platform-tokens.js";
import { computerRunCost, rateAt } from "./platform-tokens.js";

const initial: PlatformTokenRateVersion = {
  ...DEFAULT_PLATFORM_TOKEN_RATES,
  effectiveFrom: new Date(0),
  microsPerToken: 1_000,
  computerStandardHourMicros: 1_000_000,
};

describe("billing currency conversion", () => {
  it("shows platform token and service costs in the configured billing currency", () => {
    const inr = usdToCurrencyRate("inr", { usdToInr: 85, usdExchangeRates: { eur: 0.9 } });
    expect(inr).toBe(85);
    // 1,000 platform tokens are one US dollar, so one token costs ₹0.085.
    expect(microsToCurrency(DEFAULT_PLATFORM_TOKEN_RATES.microsPerToken, inr)).toBeCloseTo(0.085);
    expect(microsToCurrency(50_000, inr)).toBeCloseTo(4.25);
    expect(currencyToMicros(4.25, inr)).toBe(50_000);
    expect(currencyToMicros(0.085, inr)).toBe(1_000);

    expect(usdToCurrencyRate("usd", { usdToInr: 85 })).toBe(1);
    expect(usdToCurrencyRate("eur", { usdToInr: 85, usdExchangeRates: { eur: 0.9 } })).toBe(0.9);
    expect(usdToCurrencyRate("EUR", { usdToInr: 85 })).toBe(0.92);
  });

  it("converts computer time with the exchange rate in effect while it ran", () => {
    const later: PlatformTokenRateVersion = {
      ...initial,
      effectiveFrom: new Date("2026-01-01T00:30:00Z"),
      usdToInr: 90,
    };
    const cost = computerRunCost(
      {
        kind: "desktop",
        size: "standard",
        ownConnection: false,
        startedAt: new Date("2026-01-01T00:00:00Z"),
        endedAt: new Date("2026-01-01T01:00:00Z"),
      },
      [initial, later],
      new Date("2026-01-01T02:00:00Z"),
      "inr",
    );
    expect(cost.micros).toBe(1_000_000);
    expect(cost.currencyAmount).toBeCloseTo(0.5 * 85 + 0.5 * 90);
  });
});

describe("platform token conversion", () => {
  it("charges one hour of a standard computer at the configured hourly cost", () => {
    const startedAt = new Date("2026-01-01T00:00:00Z");
    const cost = computerRunCost(
      {
        kind: "desktop",
        size: "standard",
        ownConnection: false,
        startedAt,
        endedAt: new Date("2026-01-01T01:00:00Z"),
      },
      [initial],
      new Date("2026-01-01T02:00:00Z"),
    );
    expect(cost.micros).toBe(1_000_000);
    expect(cost.tokens).toBe(1_000);
  });

  it("keeps time before a rate change at the earlier rate", () => {
    const later: PlatformTokenRateVersion = {
      ...initial,
      effectiveFrom: new Date("2026-01-01T00:30:00Z"),
      computerStandardHourMicros: 2_000_000,
    };
    const cost = computerRunCost(
      {
        kind: "desktop",
        size: "standard",
        ownConnection: false,
        startedAt: new Date("2026-01-01T00:00:00Z"),
        endedAt: new Date("2026-01-01T01:00:00Z"),
      },
      [initial, later],
      new Date("2026-01-01T02:00:00Z"),
    );
    expect(cost.micros).toBe(1_500_000);
    expect(cost.tokens).toBe(1_500);
    expect(rateAt([initial, later], new Date("2026-01-01T00:10:00Z"))).toBe(initial);
  });

  it("uses the connected computer provider price and adds the platform fee", () => {
    const priced: PlatformTokenRateVersion = {
      ...initial,
      platformFeePercent: 20,
      providerPrices: {
        computer: {
          provider: "e2b",
          label: "E2B",
          hourMicros: 165_600,
          source: "E2B published price list",
          checkedAt: "2026-12-20",
        },
      },
    };
    const cost = computerRunCost(
      {
        kind: "desktop",
        size: "standard",
        ownConnection: false,
        startedAt: new Date("2026-01-01T00:00:00Z"),
        endedAt: new Date("2026-01-01T01:00:00Z"),
      },
      [priced],
      new Date("2026-01-01T02:00:00Z"),
    );
    expect(cost.micros).toBe(165_600);
    expect(cost.chargedMicros).toBeCloseTo(198_720);
    expect(cost.tokens).toBeCloseTo(198.72);
  });

  it("does not charge a computer on the owner's own connection", () => {
    const cost = computerRunCost(
      {
        kind: "desktop",
        size: "standard",
        ownConnection: true,
        startedAt: new Date("2026-01-01T00:00:00Z"),
        endedAt: new Date("2026-01-01T01:00:00Z"),
      },
      [initial],
      new Date("2026-01-01T02:00:00Z"),
    );
    expect(cost).toMatchObject({ micros: 0, tokens: 0 });
  });
});

describe("top-up token quote", () => {
  it("grants tokens from the paid amount after the payment fee", () => {
    expect(quoteTopUpTokens(300, "inr", DEFAULT_PLATFORM_TOKEN_RATES)).toBe(34);
    expect(
      quoteTopUpTokens(300, "inr", { ...DEFAULT_PLATFORM_TOKEN_RATES, usdToInr: 90 }),
    ).toBeLessThan(34);
    expect(quoteTopUpTokens(99, "inr", DEFAULT_PLATFORM_TOKEN_RATES)).toBe(0);
  });
});
