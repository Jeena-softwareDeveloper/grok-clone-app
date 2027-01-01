import { expect, it } from "vitest";
import { planGrantEffect } from "./plan-grant-effect";

const now = Date.parse("2026-12-27T00:00:00Z");
const paidStandard = { planStatus: "paid", planTier: "standard", compExpiresAt: null } as const;

it("raises a paid customer only to a higher tier, for the chosen months", () => {
  expect(planGrantEffect(paidStandard, "pro", "1", now)).toEqual({
    kind: "raises",
    paidTier: "standard",
    endsAt: "2027-01-26T00:00:00.000Z",
  });
  expect(planGrantEffect(paidStandard, "standard", "1", now)).toMatchObject({ kind: "covered" });
  expect(planGrantEffect({ ...paidStandard, planTier: "credits" }, "max", "1", now)).toMatchObject({
    kind: "covered",
  });
});

it("extends a running grant from its end", () => {
  const raised = { planStatus: "paid", planTier: "pro", compExpiresAt: "2027-01-26T00:00:00Z" };
  expect(planGrantEffect(raised as never, "pro", "1", now)).toEqual({
    kind: "extends",
    endsAt: "2027-02-25T00:00:00.000Z",
  });
});

it("grants access to a customer who is not paying, and waits for valid months", () => {
  const free = { planStatus: "free", planTier: null, compExpiresAt: null } as const;
  expect(planGrantEffect(free, "pro", "2", now)).toMatchObject({ kind: "grants" });
  expect(planGrantEffect(free, "pro", "0", now)).toBeNull();
  expect(planGrantEffect(undefined, "pro", "1", now)).toBeNull();
});

it("extends a complimentary grant of the same tier from its end", () => {
  const complimentary = {
    planStatus: "complimentary",
    planTier: "ultra",
    compExpiresAt: "2027-01-31T00:00:00Z",
  } as const;
  expect(planGrantEffect(complimentary, "ultra", "1", now)).toEqual({
    kind: "extends",
    endsAt: "2027-03-02T00:00:00.000Z",
  });
});
