import type { BillingCancellationReason, ByokTier } from "@rakazo/contracts";

/** Provider-neutral subscription state. Vendor-specific states map onto these. */
export type BillingSubscriptionStatus =
  | "trialing"
  | "active"
  | "incomplete"
  /** No access; the subscription resumes from the billing portal, so a new checkout would double-bill. */
  | "past_due"
  | "unpaid"
  | "paused"
  | "canceled";

export interface BillingPrice {
  /** Minor currency units, e.g. cents. */
  amount: number;
  currency: string;
  interval: "day" | "week" | "month" | "year";
  intervalCount: number;
}

export interface BillingCreditPurchase {
  /** Stable provider payment identity, including any subsequent refund adjustment. */
  id: string;
  /** Paid net of refunds and lost disputes; a reduction is final. */
  amountCents: number;
  /** Part of `amountCents` an open payment dispute holds back; it returns if the dispute is won. */
  disputedCents?: number;
  /** Subscription service-period end; absent for non-expiring top-ups. */
  expiresAt?: string;
}

export interface BillingPlanPayment {
  invoiceId: string;
  /** Paid before tax, in the currency's minor units. */
  amountCents: number;
  /** Lowercase ISO 4217 code. */
  currency: string;
  createdAt: Date;
  /** Every payment on it refunded in full, or lost to a dispute. */
  reversed: boolean;
}

export interface BillingInvoiceRefund {
  invoiceId: string;
  /** The number on the customer's receipt; null when the provider gave the invoice none. */
  invoiceNumber: string | null;
  /** When the invoice was created, as an ISO timestamp. */
  createdAt: string;
  /** The id the provider's credit purchases list the invoice's payment under; read on a preview. */
  creditPurchaseId: string;
  amountMinor: number;
  currency: string;
  state: "refundable" | "pending" | "succeeded";
  refundId?: string;
  /** What the refund returns, once there is one; it can be less than the charge. */
  refundedMinor?: number;
}

export interface BillingPaymentSnapshot {
  id: string;
  orderId: string | null;
  invoiceId: string | null;
  amountMinor: number;
  refundedMinor: number;
  currency: string;
  status: "captured" | "partially_refunded" | "refunded" | "pending" | "failed";
  kind: "subscription" | "credit_pack";
  planId: string | null;
  /** The period a plan payment bought, when its checkout recorded one. */
  interval?: "month" | "year";
  refundId: string | null;
  createdAt: Date;
}

export interface BillingRefundResult {
  refundId: string;
  amountMinor: number;
  status: string;
}

export interface BillingCreditCheckoutRequest {
  customerId: string;
  amountCents: number;
  monthly: boolean;
  successUrl: string;
  cancelUrl: string;
  currency?: string;
  providerPlanId?: string;
  planId?: string;
  /** The plan period a one-time payment buys. */
  interval?: "month" | "year";
  description?: string;
  customerEmail?: string;
}

export interface BillingByokCheckoutRequest extends Omit<BillingCreditCheckoutRequest, "monthly"> {
  /** How often `amountCents` bills; monthly when omitted. */
  interval?: "month" | "year";
  /** Standard when omitted. */
  tier?: ByokTier;
  /** Omitted when the customer has already used its trial. */
  trialDays?: number;
  /** Explicit minor-unit price for custom DB-backed plans. */
  amountMinor?: number;
}

/** Full subscription state for one billing customer, re-fetched from the provider on every sync. */
export interface BillingSubscriptionSnapshot {
  creditAmountCents?: number;
  subscriptionId: string;
  subscriptionItemId: string;
  priceId: string;
  status: BillingSubscriptionStatus;
  seats: number;
  trialEndsAt: Date | null;
  /** Start of the period being billed, or of the trial while one runs. */
  currentPeriodStartsAt: Date | null;
  currentPeriodEndsAt: Date | null;
  cancelAtPeriodEnd: boolean;
  endedAt: Date | null;
  /**
   * When the latest invoice was settled, if it billed anything: a trial's free invoice is no
   * payment. For a subscription that no longer grants access, its first paid invoice counts too.
   */
  paidAt?: Date;
  /** The flat own-key plan, which grants access without credits. */
  byokPlan?: boolean;
  /** What the own-key plan bills each period, which stays at the price it was bought at. */
  byokPriceCents?: number;
  /** The own-key plan's billing period. */
  byokInterval?: "month" | "year";
  /** The own-key plan's tier, which the provider reports with the plan. */
  byokTier?: ByokTier;
  /** Stable identity of the subscription's card across customers, when the provider has one. */
  cardFingerprint?: string;
  cancellationReason?: BillingCancellationReason;
  cancellationComment?: string;
}

/** One own-key plan: its tier, how often it bills, and what it bills each period. */
export interface BillingByokPlan {
  tier: ByokTier;
  interval: "month" | "year";
  amountCents: number;
}

export interface BillingCheckoutRequest {
  customerId: string;
  seats: number;
  /** Omitted when the customer has already used its trial. */
  trialDays?: number;
  successUrl: string;
  cancelUrl: string;
  currency?: string;
  providerPlanId?: string;
  planId?: string;
  amountMinor?: number;
  interval?: "month" | "year";
}

/** Fields a client needs to open checkout on the current page. The secret key stays on the server. */
export interface BillingInPageCheckout {
  keyId: string;
  subscriptionId?: string;
  orderId?: string;
  amountMinor?: number;
  currency?: string;
  name?: string;
  description?: string;
  email?: string;
  qrCodeId?: string;
  qrImageUrl?: string;
  /** The `upi://` text inside the QR, so a client can draw the code without the provider's poster. */
  upiQrPayload?: string;
}

export interface BillingCheckoutSession {
  id: string;
  url: string;
  checkout?: BillingInPageCheckout;
}
