import { describe, expect, it } from "vitest";
import { planWeekTokenAmounts, weeklyPlanTokens } from "./platform-tokens.js";

describe("plan token limits", () => {
  it("splits a month into four weeks that add up to the monthly tokens", () => {
    expect(weeklyPlanTokens(20_000)).toBe(5_000);
    expect(planWeekTokenAmounts(20_000)).toEqual([5_000, 5_000, 5_000, 5_000]);
    expect(weeklyPlanTokens(70_000)).toBe(17_500);
    expect(planWeekTokenAmounts(70_000)).toEqual([17_500, 17_500, 17_500, 17_500]);
    expect(planWeekTokenAmounts(10)).toEqual([2, 2, 2, 4]);
    expect(planWeekTokenAmounts(10).reduce((sum, week) => sum + week, 0)).toBe(10);
  });
});
