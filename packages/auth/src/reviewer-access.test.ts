import { describe, expect, it } from "vitest";
import { isReviewerEmail, parseReviewerAccess } from "./reviewer-access.js";

describe("parseReviewerAccess", () => {
  it("stays off when neither value is set", () => {
    expect(parseReviewerAccess({})).toBeUndefined();
  });

  it("requires both values and a 6-digit code", () => {
    expect(() => parseReviewerAccess({ REVIEWER_EMAIL: "reviewer@example.test" })).toThrow(
      /together/,
    );
    expect(() =>
      parseReviewerAccess({ REVIEWER_EMAIL: "reviewer@example.test", REVIEWER_OTP: "12" }),
    ).toThrow(/6-digit/);
  });

  it("matches only the configured email", () => {
    const reviewer = parseReviewerAccess({
      REVIEWER_EMAIL: " Reviewer@Example.TEST ",
      REVIEWER_OTP: "123456",
    });
    expect(reviewer).toEqual({ email: "reviewer@example.test", otp: "123456" });
    expect(isReviewerEmail("REVIEWER@example.test", reviewer)).toBe(true);
    expect(isReviewerEmail("other@example.test", reviewer)).toBe(false);
  });
});
