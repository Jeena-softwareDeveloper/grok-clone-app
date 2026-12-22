import { describe, expect, it } from "vitest";
import { billingMonthWindow, billingWeekWindow, weekPlanTokens } from "./plan-token-schedule.js";

describe("plan token schedule", () => {
  const monthStart = new Date("2026-03-01T00:00:00.000Z");
  const monthEnd = new Date("2026-04-01T00:00:00.000Z");

  it("unlocks one quarter of the monthly tokens each week", () => {
    expect(weekPlanTokens(20_000, 0)).toBe(5_000);
    expect([0, 1, 2, 3].reduce((sum, week) => sum + weekPlanTokens(20_000, week), 0)).toBe(20_000);
  });

  it("splits a month into four weeks and keeps the last week until the month ends", () => {
    const week1 = billingWeekWindow({ start: monthStart, end: monthEnd }, monthStart);
    expect(week1).toMatchObject({
      index: 0,
      start: monthStart,
      end: new Date("2026-03-08T00:00:00.000Z"),
    });
    const week4 = billingWeekWindow(
      { start: monthStart, end: monthEnd },
      new Date("2026-03-25T00:00:00.000Z"),
    );
    expect(week4).toMatchObject({
      index: 3,
      start: new Date("2026-03-22T00:00:00.000Z"),
      end: monthEnd,
    });
  });

  it("splits a yearly period into months from the period start", () => {
    const yearStart = new Date("2026-01-15T00:00:00.000Z");
    const yearEnd = new Date("2027-01-15T00:00:00.000Z");
    expect(billingMonthWindow(yearStart, yearEnd, new Date("2026-01-20T00:00:00.000Z"))).toEqual({
      start: yearStart,
      end: new Date("2026-02-15T00:00:00.000Z"),
    });
    expect(billingMonthWindow(yearStart, yearEnd, new Date("2026-03-20T00:00:00.000Z"))).toEqual({
      start: new Date("2026-03-15T00:00:00.000Z"),
      end: new Date("2026-04-15T00:00:00.000Z"),
    });
  });
});
