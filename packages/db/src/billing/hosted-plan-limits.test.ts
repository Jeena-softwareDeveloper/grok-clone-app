import { describe, expect, it } from "vitest";
import { hostedPlanAllowsTeam } from "./hosted-plan-limits.js";

describe("hostedPlanAllowsTeam", () => {
  it("keeps Base on the personal plan and opens Pro and above", () => {
    expect(hostedPlanAllowsTeam("base")).toBe(false);
    expect(hostedPlanAllowsTeam(null)).toBe(false);
    expect(hostedPlanAllowsTeam("pro")).toBe(true);
    expect(hostedPlanAllowsTeam("max")).toBe(true);
    expect(hostedPlanAllowsTeam("ultra")).toBe(true);
  });
});
