import type { BillingPaymentSnapshot } from "@rakazo/adapter-kit";
import { readNoteString } from "./razorpay-notes.js";
import type { Invoice, Notes, Subscription } from "./razorpay-schemas.js";
import {
  invoiceSchema,
  listResponseSchema,
  orderSchema,
  paymentSchema,
} from "./razorpay-schemas.js";

type CheckoutRef = {
  kind: "subscription" | "order" | "payment_link" | "qr_code";
  providerId: string;
};

type PaymentSync = {
  request(method: "GET" | "POST" | "PATCH", path: string): Promise<unknown>;
  orMissing<T>(read: Promise<T>): Promise<T | undefined>;
  storedCheckouts(customerId: string): Promise<CheckoutRef[]>;
  ordersFor(stored: CheckoutRef[]): Promise<{ items: Array<{ id: string; notes: Notes }> }>;
  subscriptionsFor(customerId: string, stored: CheckoutRef[]): Promise<Subscription[]>;
  collectCheckoutPayments(
    stored: CheckoutRef[],
    paymentById: Map<string, ReturnType<typeof paymentSchema.parse>>,
  ): Promise<void>;
  invoiceFor(invoiceId: string): Promise<Invoice | undefined>;
  subscriptionFor(invoice: Invoice): Promise<Subscription | undefined>;
  isMissing(error: unknown): boolean;
  noteIn(sources: readonly (Notes | undefined)[], key: string): string | undefined;
  subscriptionPlanId(notes: Notes): string | undefined;
};

/** Payments for one customer, from stored checkout ids plus the account-wide lists. */
export async function listRazorpayCustomerPayments(
  sync: PaymentSync,
  customerId: string,
): Promise<BillingPaymentSnapshot[]> {
  const stored = await sync.storedCheckouts(customerId);
  const [listedPayments, listedOrders, storedOrders, subscriptions] = await Promise.all([
    listResponseSchema(paymentSchema).parseAsync(
      await sync.request("GET", "/v1/payments?count=100"),
    ),
    listResponseSchema(orderSchema).parseAsync(await sync.request("GET", "/v1/orders?count=100")),
    sync.ordersFor(stored),
    sync.orMissing(sync.subscriptionsFor(customerId, stored)),
  ]);
  const orders = {
    items: [
      ...storedOrders.items,
      ...listedOrders.items.filter(
        (order) => !storedOrders.items.some((storedOrder) => storedOrder.id === order.id),
      ),
    ],
  };
  const payments = { items: listedPayments.items };
  const orderById = new Map(orders.items.map((order) => [order.id, order]));
  const paymentById = new Map(payments.items.map((payment) => [payment.id, payment]));
  await sync.collectCheckoutPayments(stored, paymentById);
  const subscriptionByInvoice = new Map<string, Subscription>();
  for (const subscription of subscriptions ?? []) {
    if (subscription.status === "created") continue;
    const invoices = await sync.orMissing(
      sync
        .request(
          "GET",
          `/v1/invoices?subscription_id=${encodeURIComponent(subscription.id)}&count=100`,
        )
        .then((body) => listResponseSchema(invoiceSchema).parse(body)),
    );
    for (const invoice of invoices?.items ?? []) {
      subscriptionByInvoice.set(invoice.id, subscription);
      if (!invoice.payment_id || paymentById.has(invoice.payment_id)) continue;
      const payment = await sync.orMissing(
        sync
          .request("GET", `/v1/payments/${encodeURIComponent(invoice.payment_id)}`)
          .then((body) => paymentSchema.parse(body)),
      );
      if (payment) paymentById.set(payment.id, payment);
    }
  }
  for (const order of orders.items) {
    if (readNoteString(order.notes, "customerId") !== customerId) continue;
    try {
      const orderPayments = listResponseSchema(paymentSchema).parse(
        await sync.request("GET", `/v1/orders/${encodeURIComponent(order.id)}/payments`),
      );
      for (const payment of orderPayments.items) paymentById.set(payment.id, payment);
    } catch (error) {
      if (sync.isMissing(error)) continue;
      throw error;
    }
  }
  const matched: BillingPaymentSnapshot[] = [];
  for (const payment of paymentById.values()) {
    let order = payment.order_id ? orderById.get(payment.order_id) : undefined;
    if (!order && payment.order_id) {
      try {
        order = orderSchema.parse(
          await sync.request("GET", `/v1/orders/${encodeURIComponent(payment.order_id)}`),
        );
        orderById.set(order.id, order);
      } catch (error) {
        if (!sync.isMissing(error)) throw error;
      }
    }
    let subscription = payment.invoice_id
      ? subscriptionByInvoice.get(payment.invoice_id)
      : undefined;
    let invoice: Invoice | undefined;
    const direct = sync.noteIn([payment.notes, order?.notes], "customerId");
    if (payment.invoice_id && !subscription && !direct) {
      invoice = await sync.invoiceFor(payment.invoice_id);
      if (invoice?.subscription_id) subscription = await sync.subscriptionFor(invoice);
      if (subscription) subscriptionByInvoice.set(payment.invoice_id, subscription);
    }
    const sources = [payment.notes, order?.notes, invoice?.notes, subscription?.notes];
    const owner =
      sync.noteIn(sources, "customerId") ??
      payment.customer_id ??
      invoice?.customer_id ??
      subscription?.customer_id;
    if (owner !== customerId) continue;
    const isCredit = sync.noteIn(sources, "creditPurchase") === "true";
    const interval = sync.noteIn(sources, "interval");
    const refunded = payment.amount_refunded ?? 0;
    const status: BillingPaymentSnapshot["status"] =
      payment.status === "failed"
        ? "failed"
        : payment.status === "created" || payment.status === "authorized"
          ? "pending"
          : refunded >= payment.amount && payment.amount > 0
            ? "refunded"
            : refunded > 0
              ? "partially_refunded"
              : "captured";
    matched.push({
      id: payment.id,
      orderId: payment.order_id ?? null,
      invoiceId: payment.invoice_id ?? null,
      amountMinor: payment.amount,
      refundedMinor: refunded,
      currency: payment.currency.toLowerCase(),
      status,
      kind: isCredit ? "credit_pack" : "subscription",
      planId:
        sync.noteIn(sources, "planId") ??
        (subscription ? sync.subscriptionPlanId(subscription.notes) : undefined) ??
        null,
      ...(interval === "month" || interval === "year" ? { interval } : {}),
      refundId: null,
      createdAt: new Date(payment.created_at * 1000),
    });
  }
  return matched;
}
