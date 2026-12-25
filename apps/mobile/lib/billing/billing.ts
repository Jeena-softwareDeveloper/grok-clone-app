import type { BillingStatus } from "@rakazo/contracts";

export type Plan = "byok" | "credits";

/** A plan that runs out on its own: a trial, a free period, or a canceled renewal. */
export function planEndsAt(status: BillingStatus): string | null {
  if (status.byokFreeUntil) return status.byokFreeUntil;
  if (status.state === "trialing") return status.trialEndsAt ?? null;
  return status.cancelAtPeriodEnd ? (status.currentPeriodEndsAt ?? null) : null;
}

/** The plan the organization pays with, once it has access. */
export function currentPlan(status: BillingStatus): Plan | null {
  if (!status.access) return null;
  return status.funding === "byok" ? "byok" : status.funding === "credits" ? "credits" : null;
}

let paywallShown = false;

/** The paywall holds the app until a plan is chosen; the inbox must not stack a second one. */
export function setPaywallShown(shown: boolean) {
  paywallShown = shown;
}

export function isPaywallShown() {
  return paywallShown;
}
