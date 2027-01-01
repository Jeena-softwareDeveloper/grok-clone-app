import type {
  BillingProvider,
  MediaGenerationProvider,
  PartnerProgram,
  ProductAnalytics,
  RealtimeFanout,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import type {
  Actor,
  BillingCheckoutResult,
  BillingClient,
  BillingStatus,
  ByokInterval,
  ByokPlanQuote,
  ByokTier,
  SaasPlanSummary,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import type { ScheduleLifecycleEmail } from "../email/lifecycle-email.js";
import type { ComputerSizes, readComputerUsage } from "./computer-usage.js";
import type { CreditCode } from "./credit-codes.js";

export type BillingServiceDeps = {
  prisma: PrismaClient;
  provider: BillingProvider;
  /** Prices computer time for the monthly allowance; without it none is shown. */
  sandbox?: SandboxProvider;
  /** The deployment's hosted media provider; without one no media balance is shown. */
  mediaGeneration?: MediaGenerationProvider;
  realtime?: RealtimeFanout;
  managedModelsAvailable?: boolean;
  /** The session cookie lives on the web origin, which also proxies /api to this server. */
  webOrigin: string;
  analytics?: ProductAnalytics;
  partnerProgram?: PartnerProgram;
  scheduleLifecycleEmail?: ScheduleLifecycleEmail;
  reviewerEmail?: string;
};

/** Product-side billing: access rules, checkout, and pull-based sync from the provider. */
export interface BillingService extends ComputerSizes {
  /** False when backed by an unconfigured dynamic billing placeholder. */
  readonly configured?: boolean;
  readonly modelCreditsEnabled: boolean;
  readonly referralsEnabled: boolean;
  readonly providerId?: string;
  refundPayment?(input: {
    paymentId: string;
    amountMinor?: number;
    reason?: string;
    idempotencyKey: string;
  }): Promise<{ refundId: string; amountMinor: number; status: string }>;
  status(actor: Actor): Promise<BillingStatus>;
  /** Lightweight credit-access check for `me` / `bootstrap`, avoiding full billing status queries. */
  modelFundingAccess?(
    actor: Actor,
  ): Promise<{ creditsAvailable: boolean; creditPurchasesEnabled: boolean }>;
  computerUsage(actor: Actor): ReturnType<typeof readComputerUsage>;
  selectFunding(
    actor: Actor,
    funding: "byok" | "credits",
    client?: BillingClient,
    interval?: ByokInterval,
    tier?: ByokTier,
  ): Promise<{ ok: true; url?: string }>;
  purchaseCredits(
    actor: Actor,
    input: { amountCents: number; monthly: boolean; client?: BillingClient },
  ): Promise<{ url: string }>;
  plans(): Promise<SaasPlanSummary[]>;
  startPlanCheckout(
    actor: Actor,
    input: {
      planId: string;
      interval?: ByokInterval;
      paymentMethod?: "upi" | "card" | "all";
      client?: BillingClient;
    },
  ): Promise<BillingCheckoutResult>;
  quoteTopUp(
    actor: Actor,
    amountMinor: number,
  ): Promise<{ amountMinor: number; currency: string; tokens: number }>;
  startTopUpCheckout(
    actor: Actor,
    input: {
      amountMinor: number;
      paymentMethod?: "upi" | "card" | "all";
      client?: BillingClient;
    },
  ): Promise<BillingCheckoutResult>;
  setMonthlyCredits(
    actor: Actor,
    amountCents: number,
    expectedAmountCents?: number,
  ): Promise<{ ok: true }>;
  checkout(
    actor: Actor,
    client?: BillingClient,
    interval?: ByokInterval,
    tier?: ByokTier,
  ): Promise<{ url: string }>;
  portal(actor: Actor, client?: BillingClient): Promise<{ url: string }>;
  /** Ends the organization's trial and bills the first period now. */
  endTrial(actor: Actor): Promise<void>;
  /** Stops renewal; access continues until the paid period ends. */
  cancelSubscription(actor: Actor): Promise<void>;
  resumeSubscription(actor: Actor): Promise<void>;
  switchToYearly(actor: Actor, quote?: ByokPlanQuote): Promise<void>;
  /** Moves the own-key plan to another tier at the same interval, billing the difference now. */
  changeTier(actor: Actor, tier: ByokTier, quote?: ByokPlanQuote): Promise<void>;
  renewTrial(
    actor: Actor,
    tier: ByokTier,
    interval: ByokInterval,
    quote?: ByokPlanQuote,
  ): Promise<void>;
  /** Re-fetches the customer's subscription and bills the member count if it drifted. */
  sync(customerId: string): Promise<void>;
  /**
   * Reports the customer's plan payments to the partner program and withdraws reversed ones, also
   * for a customer whose organization was deleted. Rejects when a withdrawal failed or the
   * payments could not be read; a failed sale report is left for the next event.
   */
  reportPartnerSales(customerId: string): Promise<void>;
  /** Syncs the actor's organization, e.g. on return from checkout before the webhook lands. */
  syncForActor(actor: Actor): Promise<void>;
  /** Pushes the organization's member count to the provider. Call when members change. */
  syncSeats(organizationId: string): Promise<void>;
  cancelForDeletedUser(userId: string): Promise<void>;
  cancelOrganizationSubscriptions(
    organizationId: string,
    expectedCustomerId?: string,
  ): Promise<void>;
  claimReferral(actor: Actor, code: string): Promise<void>;
  /** Owners only: adds a credit code's credits to the organization, once per account. */
  redeemCreditCode(actor: Actor, code: CreditCode): Promise<void>;
}

/** False only when the service explicitly wraps an unconfigured dynamic provider placeholder. */
export function isBillingConfigured(
  billing: Pick<BillingService, "configured"> | undefined,
): boolean {
  return Boolean(billing && billing.configured !== false);
}
