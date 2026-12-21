import { DEFAULT_PLATFORM_TOKEN_RATES } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import type { PlatformTokenRateVersion } from "./platform-tokens.js";
import { computerRunCost, rateAt } from "./platform-tokens.js";

const initial: PlatformTokenRateVersion = {
  ...DEFAULT_PLATFORM_TOKEN_RATES,
  effectiveFrom: new Date(0),
  microsPerToken: 1_000,
  computerStandardHourMicros: 1_000_000,
};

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
    expect(cost).toEqual({ micros: 0, tokens: 0 });
  });
});
