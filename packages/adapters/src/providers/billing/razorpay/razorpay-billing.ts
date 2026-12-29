import type {
  BillingByokCheckoutRequest,
  BillingCheckoutRequest,
  BillingCheckoutSession,
  BillingCreditCheckoutRequest,
  BillingCreditPurchase,
  BillingInvoiceRefund,
  BillingPaymentSnapshot,
  BillingPlanPayment,
  BillingPrice,
  BillingProvider,
  BillingRefundResult,
  BillingSubscriptionSnapshot,
  BillingSubscriptionStatus,
} from "@rakazo/adapter-kit";
import { BillingCheckoutCompletedError, BillingCustomerNotFoundError } from "@rakazo/adapter-kit";
import { hostedPlanIdForTier, tierForHostedPlanId } from "@rakazo/contracts";
import { abortableDelay, ClientError, readBoundedJsonResponse, retry } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging";
import type { z } from "zod";
import { holdsBillingSubscription, pickBillingSubscription } from "../stripe/stripe-billing.js";
import { listRazorpayCustomerPayments } from "./razorpay-customer-payments.js";
import { readNoteString } from "./razorpay-notes.js";
import type { Invoice, Notes, Subscription } from "./razorpay-schemas.js";
import {
  customerSchema,
  invoiceSchema,
  listResponseSchema,
  orderSchema,
  paymentLinkSchema,
  paymentSchema,
  planSchema,
  qrCodeSchema,
  refundSchema,
  subscriptionSchema,
} from "./razorpay-schemas.js";
import { parseRazorpayWebhook } from "./razorpay-webhook.js";
import { readUpiQrPayload } from "./upi-qr-payload.js";

export { parseRazorpayWebhook };

const MAX_RETRIES = 2;
const MAX_RETRY_DELAY_MS = 5_000;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const DEFAULT_BILLING_CYCLES_MONTHLY = 120;
const DEFAULT_BILLING_CYCLES_ANNUAL = 10;

type RazorpayCheckoutKind = "subscription" | "order" | "payment_link" | "qr_code";

type RazorpayCheckoutRef = {
  kind: RazorpayCheckoutKind;
  providerId: string;
};

interface RazorpayCheckoutStore {
  record(customerId: string, refs: readonly RazorpayCheckoutRef[]): Promise<void>;
  list(customerId: string): Promise<RazorpayCheckoutRef[]>;
}

interface RazorpayBillingConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  defaultPlanId?: string;
  currency?: string;
  fetch?: typeof fetch;
  apiBase?: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  checkouts?: RazorpayCheckoutStore;
}

class RazorpayRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "RazorpayRequestError";
  }
}

export function mapRazorpaySubscriptionStatus(status: string): BillingSubscriptionStatus {
  switch (status) {
    case "active":
      return "active";
    case "created":
    case "authenticated":
      return "incomplete";
    case "pending":
    case "halted":
      return "past_due";
    case "paused":
      return "paused";
    case "cancelled":
    case "completed":
    case "expired":
      return "canceled";
    default:
      return "incomplete";
  }
}

/** The first of these notes that holds `key`. */
function noteIn(sources: readonly (Notes | undefined)[], key: string): string | undefined {
  for (const notes of sources) {
    const value = readNoteString(notes, key);
    if (value) return value;
  }
  return undefined;
}

/** The plan a subscription was bought for; older subscriptions recorded only their tier. */
function subscriptionPlanId(notes: Notes): string | undefined {
  const planId = readNoteString(notes, "planId");
  if (planId) return planId;
  const tier = readNoteString(notes, "tier");
  return tier ? hostedPlanIdForTier(tier) : undefined;
}

function isMissingRazorpayRecord(error: unknown): boolean {
  return (
    error instanceof BillingCustomerNotFoundError ||
    (error instanceof RazorpayRequestError && error.status === 404)
  );
}

/** Razorpay REST API adapter behind the provider-neutral BillingProvider interface. */
export class RazorpayBillingProvider implements BillingProvider {
  private readonly config: RazorpayBillingConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly apiBase: string;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly checkouts: RazorpayCheckoutStore | undefined;

  constructor(config: RazorpayBillingConfig) {
    this.config = config;
    this.fetchImpl = config.fetch ?? fetch;
    this.apiBase = config.apiBase ?? "https://api.razorpay.com";
    this.now = config.now ?? Date.now;
    this.sleep = config.sleep ?? ((ms) => abortableDelay(ms));
    this.checkouts = config.checkouts;
  }

  private async rememberCheckouts(customerId: string, refs: RazorpayCheckoutRef[]) {
    if (!this.checkouts || refs.length === 0) return;
    await this.checkouts.record(customerId, refs);
  }

  private async storedCheckouts(customerId: string): Promise<RazorpayCheckoutRef[]> {
    return this.checkouts ? this.checkouts.list(customerId) : [];
  }

  describe() {
    return {
      id: "razorpay",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { trials: false, portal: false, modelCredits: true },
    };
  }

  async getPrice(): Promise<BillingPrice> {
    if (!this.config.defaultPlanId) {
      return {
        amount: 49900,
        currency: this.config.currency ?? "inr",
        interval: "month",
        intervalCount: 1,
      };
    }
    const plan = planSchema.parse(
      await this.request("GET", `/v1/plans/${encodeURIComponent(this.config.defaultPlanId)}`),
    );
    return {
      amount: plan.item.amount,
      currency: plan.item.currency.toLowerCase(),
      interval: plan.period === "yearly" ? "year" : "month",
      intervalCount: plan.interval ?? 1,
    };
  }

  async createCustomer(input: { email: string; organizationId: string }) {
    const created = customerSchema.parse(
      await this.request("POST", "/v1/customers", {
        name: input.email.split("@")[0] || "Customer",
        email: input.email,
        fail_existing: "0",
        notes: { organization_id: input.organizationId },
      }),
    );
    return { customerId: created.id };
  }

  async createCheckout(input: BillingCheckoutRequest) {
    const live = await this.getCustomerSubscription(input.customerId);
    if (live && holdsBillingSubscription(live.status)) {
      throw new BillingCheckoutCompletedError();
    }
    const planId =
      input.providerPlanId ??
      (input.planId ? undefined : this.config.defaultPlanId) ??
      (await this.createDynamicPlan({
        name: input.planId ?? "SaaS Plan",
        amountMinor: input.amountMinor ?? 49900,
        currency: (input.currency ?? this.config.currency ?? "inr").toUpperCase(),
        interval: input.interval ?? "month",
      }));
    const interval = input.interval ?? "month";
    const sub = subscriptionSchema.parse(
      await this.request("POST", "/v1/subscriptions", {
        plan_id: planId,
        customer_notify: 1,
        quantity: input.seats,
        total_count:
          interval === "year" ? DEFAULT_BILLING_CYCLES_ANNUAL : DEFAULT_BILLING_CYCLES_MONTHLY,
        notes: {
          customerId: input.customerId,
          ...(input.planId ? { planId: input.planId } : {}),
          interval,
        },
      }),
    );
    if (!sub.short_url) throw new Error("Razorpay subscription did not return a checkout url");
    await this.rememberCheckouts(input.customerId, [{ kind: "subscription", providerId: sub.id }]);
    return this.subscriptionCheckout(sub.id, sub.short_url, {
      name: input.planId ?? "SaaS Plan",
      amountMinor: input.amountMinor,
      currency: (input.currency ?? this.config.currency ?? "inr").toUpperCase(),
    });
  }

  async createByokCheckout(input: BillingByokCheckoutRequest) {
    const live = await this.getCustomerSubscription(input.customerId);
    if (live && holdsBillingSubscription(live.status)) {
      throw new BillingCheckoutCompletedError();
    }
    const interval = input.interval ?? "month";
    const currency = (input.currency ?? this.config.currency ?? "inr").toUpperCase();
    const amountMinor = input.amountMinor ?? input.amountCents;
    const planId =
      input.providerPlanId ??
      (input.planId ? undefined : this.config.defaultPlanId) ??
      (await this.createDynamicPlan({
        name: input.description ?? `Plan (${input.tier ?? "standard"})`,
        amountMinor,
        currency,
        interval,
      }));
    const sub = subscriptionSchema.parse(
      await this.request("POST", "/v1/subscriptions", {
        plan_id: planId,
        customer_notify: 1,
        total_count:
          interval === "year" ? DEFAULT_BILLING_CYCLES_ANNUAL : DEFAULT_BILLING_CYCLES_MONTHLY,
        notes: {
          customerId: input.customerId,
          tier: input.tier ?? "standard",
          interval,
          ...(input.planId ? { planId: input.planId } : {}),
          ...(input.amountMinor ? { amountMinor: String(input.amountMinor) } : {}),
        },
      }),
    );
    if (!sub.short_url) throw new Error("Razorpay subscription did not return a checkout url");
    await this.rememberCheckouts(input.customerId, [{ kind: "subscription", providerId: sub.id }]);
    return this.subscriptionCheckout(sub.id, sub.short_url, {
      name: input.description ?? `Plan (${input.tier ?? "standard"})`,
      email: input.customerEmail,
      amountMinor,
      currency,
    });
  }

  async createCreditCheckout(input: BillingCreditCheckoutRequest) {
    if (input.monthly && input.providerPlanId) {
      return this.createCheckout({
        customerId: input.customerId,
        seats: 1,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        providerPlanId: input.providerPlanId,
        planId: input.planId,
        currency: input.currency,
        amountMinor: input.amountCents,
        interval: "month",
      });
    }
    const currency = (input.currency ?? this.config.currency ?? "inr").toUpperCase();
    const notes = {
      customerId: input.customerId,
      creditPurchase: "true",
      amountCents: String(input.amountCents),
      amountMinor: String(input.amountCents),
      ...(input.planId ? { planId: input.planId } : {}),
      ...(input.interval ? { interval: input.interval } : {}),
    };
    const description = input.description ?? "AI Workspace Credits";
    const [order, link, qr] = await Promise.all([
      orderSchema.parseAsync(
        await this.request("POST", "/v1/orders", {
          amount: input.amountCents,
          currency,
          notes,
        }),
      ),
      // Older apps still open `url`. New apps pay the order or direct QR on the page.
      paymentLinkSchema.parseAsync(
        await this.request("POST", "/v1/payment_links", {
          amount: input.amountCents,
          currency,
          description,
          callback_url: input.successUrl,
          callback_method: "get",
          notes,
        }),
      ),
      currency === "INR"
        ? this.tryCreateUpiQr({ amountMinor: input.amountCents, description, notes })
        : Promise.resolve(null),
    ]);
    await this.rememberCheckouts(input.customerId, [
      { kind: "order", providerId: order.id },
      { kind: "payment_link", providerId: link.id },
      ...(qr ? [{ kind: "qr_code" as const, providerId: qr.id }] : []),
    ]);
    return {
      id: order.id,
      url: link.short_url,
      checkout: {
        keyId: this.config.keyId,
        orderId: order.id,
        amountMinor: input.amountCents,
        currency,
        name: description,
        ...(input.customerEmail ? { email: input.customerEmail } : {}),
        ...(qr ? { qrCodeId: qr.id, qrImageUrl: qr.image_url } : {}),
        ...(qr?.payload ? { upiQrPayload: qr.payload } : {}),
      },
    };
  }

  private async tryCreateUpiQr(input: {
    amountMinor: number;
    description: string;
    notes: Record<string, string>;
  }) {
    let qr: z.infer<typeof qrCodeSchema>;
    try {
      qr = qrCodeSchema.parse(
        await this.request("POST", "/v1/payments/qr_codes", {
          type: "upi_qr",
          name: "Jeenora Desk",
          usage: "single_use",
          fixed_amount: true,
          payment_amount: Math.max(100, input.amountMinor),
          description: input.description,
          // Razorpay rejects a close_by under 15 minutes ahead; the margin covers clock skew.
          close_by: Math.floor(this.now() / 1000) + 1200,
          notes: input.notes,
        }),
      );
    } catch (error) {
      await bestEffort("create razorpay upi qr", Promise.reject(error));
      return null;
    }
    const payload = await bestEffort(
      "read razorpay upi qr",
      readUpiQrPayload(qr.image_url, this.fetchImpl),
    );
    return { ...qr, payload };
  }

  /** A card typed on our page pays the subscription's first charge, so it carries the amount. */
  private subscriptionCheckout(
    id: string,
    url: string,
    details: { name: string; email?: string; amountMinor?: number; currency: string },
  ): BillingCheckoutSession {
    return {
      id,
      url,
      checkout: {
        keyId: this.config.keyId,
        subscriptionId: id,
        name: details.name,
        currency: details.currency,
        ...(details.amountMinor ? { amountMinor: details.amountMinor } : {}),
        ...(details.email ? { email: details.email } : {}),
      },
    };
  }

  async expireOpenCheckouts(customerId: string): Promise<void> {
    const stored = await this.storedCheckouts(customerId);
    const subscriptions = await this.subscriptionsFor(customerId, stored);
    for (const sub of subscriptions) {
      if (sub.status !== "created" && sub.status !== "authenticated") continue;
      await this.request("POST", `/v1/subscriptions/${encodeURIComponent(sub.id)}/cancel`, {
        cancel_at_cycle_end: 0,
      }).catch((err) => {
        if (isMissingRazorpayRecord(err)) return;
        throw err;
      });
    }
    for (const ref of stored) {
      if (ref.kind === "payment_link") await this.closePaymentLink(ref.providerId);
      if (ref.kind === "qr_code") await this.closeQrCode(ref.providerId);
    }
  }

  async expireCheckout(id: string): Promise<void> {
    if (id.startsWith("plink_")) {
      await this.closePaymentLink(id);
      return;
    }
    if (id.startsWith("qr_")) {
      await this.closeQrCode(id);
      return;
    }
    if (id.startsWith("sub_")) {
      await this.request("POST", `/v1/subscriptions/${encodeURIComponent(id)}/cancel`, {
        cancel_at_cycle_end: 0,
      }).catch((err) => {
        if (isMissingRazorpayRecord(err)) return;
        throw err;
      });
    }
  }

  private async closePaymentLink(id: string) {
    await this.request("POST", `/v1/payment_links/${encodeURIComponent(id)}/cancel`).catch(
      (err) => {
        if (
          isMissingRazorpayRecord(err) ||
          (err instanceof RazorpayRequestError && err.status === 400)
        )
          return;
        throw err;
      },
    );
  }

  private async closeQrCode(id: string) {
    await this.request("POST", `/v1/payments/qr_codes/${encodeURIComponent(id)}/close`).catch(
      (err) => {
        if (
          isMissingRazorpayRecord(err) ||
          (err instanceof RazorpayRequestError && err.status === 400)
        )
          return;
        throw err;
      },
    );
  }

  async createPortal(): Promise<{ url: string }> {
    throw new ClientError(
      "BAD_REQUEST",
      "Self-serve customer billing portal is not supported by this payment provider",
    );
  }

  async getCustomerSubscription(customerId: string): Promise<BillingSubscriptionSnapshot | null> {
    const stored = await this.storedCheckouts(customerId);
    const subs = await this.subscriptionsFor(customerId, stored);
    if (subs.length === 0) return null;
    const snapshots = subs.map((sub) => {
      const interval = readNoteString(sub.notes, "interval") === "year" ? "year" : "month";
      const tierRaw = readNoteString(sub.notes, "tier");
      const planNote = readNoteString(sub.notes, "planId");
      const byokTier =
        tierRaw === "pro" || tierRaw === "max" || tierRaw === "ultra"
          ? tierRaw
          : planNote
            ? tierForHostedPlanId(planNote)
            : "standard";
      const amountNote = Number(readNoteString(sub.notes, "amountMinor"));
      const snapshot: BillingSubscriptionSnapshot = {
        subscriptionId: sub.id,
        subscriptionItemId: sub.plan_id ?? sub.id,
        priceId: sub.plan_id ?? "razorpay_plan",
        status: mapRazorpaySubscriptionStatus(sub.status),
        seats: sub.quantity ?? 1,
        trialEndsAt: null,
        currentPeriodStartsAt: sub.current_start ? new Date(sub.current_start * 1000) : null,
        currentPeriodEndsAt: sub.current_end ? new Date(sub.current_end * 1000) : null,
        cancelAtPeriodEnd:
          sub.has_scheduled_changes === true &&
          mapRazorpaySubscriptionStatus(sub.status) === "active",
        endedAt: sub.ended_at ? new Date(sub.ended_at * 1000) : null,
        byokPlan: true,
        byokTier,
        byokInterval: interval,
        ...(Number.isFinite(amountNote) && amountNote > 0 ? { byokPriceCents: amountNote } : {}),
      };
      return {
        status: snapshot.status,
        created: sub.created_at ?? 0,
        snapshot,
      };
    });
    return pickBillingSubscription(snapshots)?.snapshot ?? null;
  }

  async listCreditPurchases(customerId: string): Promise<BillingCreditPurchase[]> {
    const payments = await this.listCustomerPayments(customerId);
    return payments
      .filter((payment) => payment.kind === "credit_pack" && payment.status !== "failed")
      .map((payment) => ({
        id: payment.id,
        amountCents: Math.max(0, payment.amountMinor - payment.refundedMinor),
      }));
  }

  async listPlanPayments(customerId: string, since: Date): Promise<BillingPlanPayment[]> {
    const payments = await this.listCustomerPayments(customerId);
    return payments
      .filter(
        (payment) =>
          payment.kind === "subscription" &&
          payment.createdAt >= since &&
          payment.status !== "pending" &&
          payment.status !== "failed",
      )
      .map((payment) => ({
        invoiceId: payment.invoiceId ?? payment.id,
        amountCents: payment.amountMinor,
        currency: payment.currency,
        createdAt: payment.createdAt,
        reversed: payment.refundedMinor >= payment.amountMinor,
      }));
  }

  async listCustomerPayments(customerId: string): Promise<BillingPaymentSnapshot[]> {
    return listRazorpayCustomerPayments(
      {
        request: (method, path) => this.request(method, path),
        orMissing: (read) => this.orMissing(read),
        storedCheckouts: (id) => this.storedCheckouts(id),
        ordersFor: (stored) => this.ordersFor(stored),
        subscriptionsFor: (id, stored) => this.subscriptionsFor(id, stored),
        collectCheckoutPayments: (stored, paymentById) =>
          this.collectCheckoutPayments(stored, paymentById),
        invoiceFor: (invoiceId) => this.invoiceFor(invoiceId),
        subscriptionFor: (invoice) => this.subscriptionFor(invoice),
        isMissing: isMissingRazorpayRecord,
        noteIn,
        subscriptionPlanId,
      },
      customerId,
    );
  }

  async refundPayment(input: {
    paymentId: string;
    amountMinor?: number;
    reason?: string;
    idempotencyKey: string;
  }): Promise<BillingRefundResult> {
    const refund = refundSchema.parse(
      await this.request(
        "POST",
        `/v1/payments/${encodeURIComponent(input.paymentId)}/refund`,
        {
          ...(input.amountMinor ? { amount: input.amountMinor } : {}),
          receipt: input.idempotencyKey.slice(0, 40),
          notes: {
            rakazo_operator_refund: input.idempotencyKey,
            ...(input.reason ? { reason: input.reason } : {}),
          },
        },
        { retry: false },
      ),
    );
    return {
      refundId: refund.id,
      amountMinor: refund.amount,
      status: refund.status ?? "processed",
    };
  }

  async refundInvoice(
    customerId: string,
    reference: string | undefined,
    confirm: boolean,
    amountMinor?: number,
  ): Promise<BillingInvoiceRefund | null> {
    const payments = await this.listCustomerPayments(customerId);
    const matches = reference
      ? payments.filter(
          (p) => p.invoiceId === reference || p.id === reference || p.orderId === reference,
        )
      : payments.filter((p) => p.amountMinor > 0 && p.status !== "failed").slice(0, 1);
    const target = matches[0];
    if (!target) return null;
    if (!confirm) {
      return {
        invoiceId: target.invoiceId ?? target.id,
        invoiceNumber: target.invoiceId,
        createdAt: target.createdAt.toISOString(),
        creditPurchaseId: target.id,
        amountMinor: target.amountMinor,
        currency: target.currency,
        state: target.refundedMinor >= target.amountMinor ? "succeeded" : "refundable",
        ...(target.refundedMinor > 0 ? { refundedMinor: target.refundedMinor } : {}),
      };
    }
    const refunded = await this.refundPayment({
      paymentId: target.id,
      amountMinor,
      idempotencyKey: `${customerId}:${target.id}`,
    });
    return {
      invoiceId: target.invoiceId ?? target.id,
      invoiceNumber: target.invoiceId,
      createdAt: target.createdAt.toISOString(),
      creditPurchaseId: target.id,
      amountMinor: target.amountMinor,
      currency: target.currency,
      state: refunded.status === "pending" ? "pending" : "succeeded",
      refundId: refunded.refundId,
      refundedMinor: refunded.amountMinor,
    };
  }

  async updateSeats(_customerId: string, _seats: number): Promise<void> {
    // Razorpay hosted subscriptions track plan/quantity per subscription entity.
  }

  async updateHostedPlan(
    customerId: string,
    input: {
      planId: string;
      interval: "month" | "year";
      amountMinor: number;
      currency: string;
      providerPlanId?: string;
      tier?: string;
    },
  ): Promise<boolean> {
    const live = await this.getCustomerSubscription(customerId);
    if (!live || (live.status !== "active" && live.status !== "trialing") || live.cancelAtPeriodEnd)
      return false;
    const planId =
      input.providerPlanId ??
      (await this.createDynamicPlan({
        name: input.planId,
        amountMinor: input.amountMinor,
        currency: input.currency.toUpperCase(),
        interval: input.interval,
      }));
    await this.request("PATCH", `/v1/subscriptions/${encodeURIComponent(live.subscriptionId)}`, {
      plan_id: planId,
      schedule_change_at: "now",
      customer_notify: 1,
      notes: {
        customerId,
        planId: input.planId,
        interval: input.interval,
        ...(input.tier ? { tier: input.tier } : {}),
        amountMinor: String(input.amountMinor),
      },
    });
    return true;
  }

  async cancelCustomerSubscriptions(customerId: string): Promise<void> {
    const stored = await this.storedCheckouts(customerId);
    const subs = await this.subscriptionsFor(customerId, stored);
    for (const sub of subs) {
      const mapped = mapRazorpaySubscriptionStatus(sub.status);
      if (mapped === "canceled") continue;
      await this.request("POST", `/v1/subscriptions/${encodeURIComponent(sub.id)}/cancel`, {
        cancel_at_cycle_end: 0,
      }).catch((err) => {
        if (err instanceof RazorpayRequestError && err.status === 404) return;
        throw err;
      });
    }
  }

  /** Stops renewal at the end of the paid cycle; Razorpay cannot undo it, so there is no resume. */
  async endByokPlans(customerId: string): Promise<void> {
    const stored = await this.storedCheckouts(customerId);
    for (const sub of await this.subscriptionsFor(customerId, stored)) {
      if (mapRazorpaySubscriptionStatus(sub.status) !== "active" || sub.has_scheduled_changes)
        continue;
      await this.request("POST", `/v1/subscriptions/${encodeURIComponent(sub.id)}/cancel`, {
        cancel_at_cycle_end: 1,
      }).catch((err) => {
        if (isMissingRazorpayRecord(err)) return;
        throw err;
      });
    }
  }

  parseWebhook(
    rawBody: string,
    headers: Headers,
  ): { customerId: string } | { paymentId: string } | "ignored" | null {
    return parseRazorpayWebhook(this.config.webhookSecret, rawBody, headers);
  }

  async customerForPayment(paymentId: string): Promise<string | null> {
    try {
      const payment = paymentSchema.parse(
        await this.request("GET", `/v1/payments/${encodeURIComponent(paymentId)}`),
      );
      return (await this.customerForPaymentRecord(payment)) ?? null;
    } catch (error) {
      if (isMissingRazorpayRecord(error)) {
        return paymentId.startsWith("order_") ? this.customerForOrder(paymentId) : null;
      }
      throw error;
    }
  }

  private async customerForOrder(orderId: string): Promise<string | null> {
    try {
      const order = orderSchema.parse(
        await this.request("GET", `/v1/orders/${encodeURIComponent(orderId)}`),
      );
      return readNoteString(order.notes, "customerId") ?? null;
    } catch (error) {
      if (isMissingRazorpayRecord(error)) return null;
      throw error;
    }
  }

  private async orMissing<T>(read: Promise<T>): Promise<T | undefined> {
    try {
      return await read;
    } catch (error) {
      if (isMissingRazorpayRecord(error)) return undefined;
      throw error;
    }
  }

  private invoiceFor(invoiceId: string): Promise<Invoice | undefined> {
    return this.orMissing(
      this.request("GET", `/v1/invoices/${encodeURIComponent(invoiceId)}`).then((body) =>
        invoiceSchema.parse(body),
      ),
    );
  }

  private async subscriptionFor(invoice: Invoice): Promise<Subscription | undefined> {
    if (!invoice.subscription_id) return undefined;
    return this.orMissing(
      this.request("GET", `/v1/subscriptions/${encodeURIComponent(invoice.subscription_id)}`).then(
        (body) => subscriptionSchema.parse(body),
      ),
    );
  }

  private async customerForPaymentRecord(
    payment: z.infer<typeof paymentSchema>,
  ): Promise<string | undefined> {
    const direct = readNoteString(payment.notes, "customerId");
    if (direct) return direct;
    if (payment.order_id) {
      const customerId = await this.customerForOrder(payment.order_id);
      if (customerId) return customerId;
    }
    const invoice = payment.invoice_id ? await this.invoiceFor(payment.invoice_id) : undefined;
    const fromInvoice = readNoteString(invoice?.notes, "customerId");
    if (fromInvoice) return fromInvoice;
    const subscription = invoice ? await this.subscriptionFor(invoice) : undefined;
    return (
      readNoteString(subscription?.notes, "customerId") ??
      payment.customer_id ??
      invoice?.customer_id ??
      subscription?.customer_id ??
      undefined
    );
  }

  private async createDynamicPlan({
    name,
    amountMinor,
    currency,
    interval,
  }: {
    name: string;
    amountMinor: number;
    currency: string;
    interval: "month" | "year";
  }): Promise<string> {
    const created = planSchema.parse(
      await this.request("POST", "/v1/plans", {
        period: interval === "year" ? "yearly" : "monthly",
        interval: 1,
        item: {
          name,
          amount: Math.max(100, amountMinor),
          currency,
        },
      }),
    );
    return created.id;
  }

  private async listMatchingSubscriptions(customerId: string) {
    const list = listResponseSchema(subscriptionSchema).parse(
      await this.request("GET", "/v1/subscriptions?count=50"),
    );
    return list.items.filter(
      (sub) =>
        sub.customer_id === customerId || readNoteString(sub.notes, "customerId") === customerId,
    );
  }

  private async subscriptionsFor(customerId: string, stored: RazorpayCheckoutRef[]) {
    const ids = stored.filter((ref) => ref.kind === "subscription").map((ref) => ref.providerId);
    const listed = await this.listMatchingSubscriptions(customerId);
    if (ids.length === 0) return listed;
    const subs: Subscription[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      const sub = await this.orMissing(
        this.request("GET", `/v1/subscriptions/${encodeURIComponent(id)}`).then((body) =>
          subscriptionSchema.parse(body),
        ),
      );
      if (!sub || seen.has(sub.id)) continue;
      seen.add(sub.id);
      subs.push(sub);
    }
    for (const sub of listed) {
      if (seen.has(sub.id)) continue;
      seen.add(sub.id);
      subs.push(sub);
    }
    return subs;
  }

  private async ordersFor(stored: RazorpayCheckoutRef[]) {
    const items: z.infer<typeof orderSchema>[] = [];
    for (const ref of stored) {
      if (ref.kind !== "order") continue;
      const order = await this.orMissing(
        this.request("GET", `/v1/orders/${encodeURIComponent(ref.providerId)}`).then((body) =>
          orderSchema.parse(body),
        ),
      );
      if (order) items.push(order);
    }
    return { items };
  }

  private async collectCheckoutPayments(
    stored: RazorpayCheckoutRef[],
    paymentById: Map<string, z.infer<typeof paymentSchema>>,
  ) {
    for (const ref of stored) {
      const path =
        ref.kind === "order"
          ? `/v1/orders/${encodeURIComponent(ref.providerId)}/payments`
          : ref.kind === "qr_code"
            ? `/v1/payments/qr_codes/${encodeURIComponent(ref.providerId)}/payments`
            : ref.kind === "payment_link"
              ? `/v1/payment_links/${encodeURIComponent(ref.providerId)}`
              : null;
      if (!path) continue;
      try {
        const body = await this.request("GET", path);
        if (ref.kind === "payment_link") {
          const payments = listResponseSchema(paymentSchema).safeParse(
            (body as { payments?: unknown }).payments ?? body,
          );
          if (payments.success) {
            for (const payment of payments.data.items) paymentById.set(payment.id, payment);
          }
          continue;
        }
        const listed = listResponseSchema(paymentSchema).parse(body);
        for (const payment of listed.items) paymentById.set(payment.id, payment);
      } catch (error) {
        if (isMissingRazorpayRecord(error)) continue;
        throw error;
      }
    }
  }

  private async request(
    method: "GET" | "POST" | "PATCH",
    path: string,
    body?: Record<string, unknown>,
    options?: { retry?: boolean },
  ): Promise<unknown> {
    const auth = Buffer.from(`${this.config.keyId}:${this.config.keySecret}`).toString("base64");
    const attempts = options?.retry === false ? 1 : MAX_RETRIES + 1;
    return retry(
      async () => {
        const res = await this.fetchImpl(`${this.apiBase}${path}`, {
          method,
          headers: {
            Authorization: `Basic ${auth}`,
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        const text = await res.text();
        if (!res.ok) {
          if (res.status === 404) throw new BillingCustomerNotFoundError();
          let message = `Razorpay HTTP ${res.status}`;
          try {
            const parsed = JSON.parse(text) as { error?: { description?: string } };
            if (parsed.error?.description) message = parsed.error.description;
          } catch {
            // Keep HTTP error fallback message.
          }
          throw new RazorpayRequestError(message, res.status);
        }
        if (text.length > MAX_RESPONSE_BYTES) {
          return readBoundedJsonResponse(new Response(text), MAX_RESPONSE_BYTES);
        }
        return text ? (JSON.parse(text) as unknown) : {};
      },
      {
        attempts,
        retryable: (err: unknown) =>
          err instanceof RazorpayRequestError && (err.status === 429 || err.status >= 500),
        delayMs: (attempt: number) => Math.min(250 * 2 ** attempt, MAX_RETRY_DELAY_MS),
        delay: (ms: number) => this.sleep(ms),
      },
    );
  }
}

export function razorpayBillingConfigFromEnv(env: {
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  razorpayWebhookSecret?: string;
  razorpayPlanId?: string;
}): RazorpayBillingConfig | undefined {
  const values = {
    RAZORPAY_KEY_ID: env.razorpayKeyId?.trim(),
    RAZORPAY_KEY_SECRET: env.razorpayKeySecret?.trim(),
    RAZORPAY_WEBHOOK_SECRET: env.razorpayWebhookSecret?.trim(),
  };
  if (!Object.values(values).some(Boolean)) return undefined;
  const missing = Object.entries(values)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(`Razorpay billing is partially configured; set ${missing.join(", ")}`);
  }
  return {
    keyId: values.RAZORPAY_KEY_ID!,
    keySecret: values.RAZORPAY_KEY_SECRET!,
    webhookSecret: values.RAZORPAY_WEBHOOK_SECRET!,
    ...(env.razorpayPlanId?.trim() ? { defaultPlanId: env.razorpayPlanId.trim() } : {}),
  };
}
