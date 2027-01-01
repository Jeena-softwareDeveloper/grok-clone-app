/** Store-review sign-in: one exact email, a fixed code from the environment, never from source. */
export type ReviewerAccess = {
  email: string;
  otp: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseReviewerAccess(source: {
  REVIEWER_EMAIL?: string;
  REVIEWER_OTP?: string;
}): ReviewerAccess | undefined {
  const email = source.REVIEWER_EMAIL?.trim().toLowerCase() ?? "";
  const otp = source.REVIEWER_OTP?.trim() ?? "";
  if (!email && !otp) return undefined;
  if (!email || !otp) {
    throw new Error("REVIEWER_EMAIL and REVIEWER_OTP must be set together");
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    throw new Error("REVIEWER_EMAIL must be an email address");
  }
  if (!/^\d{6}$/.test(otp)) {
    throw new Error("REVIEWER_OTP must be a 6-digit code");
  }
  return { email, otp };
}

export function isReviewerEmail(email: string, reviewer: ReviewerAccess | undefined): boolean {
  return Boolean(reviewer && email.trim().toLowerCase() === reviewer.email);
}
