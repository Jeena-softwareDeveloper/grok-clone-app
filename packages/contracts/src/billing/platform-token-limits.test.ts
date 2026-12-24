import { describe, expect, it } from "vitest";
import {
  limitLeftPercent,
  limitUsedPercent,
  planWeekTokenAmounts,
  topUpMinMinor,
  topUpPresetAmounts,
  weeklyPlanTokens,
} from "./platform-tokens.js";

describe("plan token limits", () => {
  it("splits a month into four weeks that add up to the monthly tokens", () => {
    expect(weeklyPlanTokens(20_000)).toBe(5_000);
    expect(planWeekTokenAmounts(20_000)).toEqual([5_000, 5_000, 5_000, 5_000]);
    expect(weeklyPlanTokens(70_000)).toBe(17_500);
    expect(planWeekTokenAmounts(70_000)).toEqual([17_500, 17_500, 17_500, 17_500]);
    expect(planWeekTokenAmounts(10)).toEqual([2, 2, 2, 4]);
    expect(planWeekTokenAmounts(10).reduce((sum, week) => sum + week, 0)).toBe(10);
  });

  it("turns remaining plan tokens into used and left percents", () => {
    expect(limitUsedPercent(5_000, 5_000)).toBe(0);
    expect(limitLeftPercent(0)).toBe(100);
    expect(limitUsedPercent(0, 5_000)).toBe(100);
    expect(limitLeftPercent(100)).toBe(0);
    expect(limitUsedPercent(2_500, 5_000)).toBe(50);
  });

  it("exposes currency-specific top-up presets starting from ₹299 for INR", () => {
    expect(topUpMinMinor("inr")).toBe(29_900);
    expect(topUpPresetAmounts("INR")).toEqual([29_900, 59_900, 99_900, 199_900]);
    expect(topUpMinMinor("usd")).toBe(500);
    expect(topUpPresetAmounts("usd")).toEqual([500, 1_000, 2_500, 5_000]);
  });
});
