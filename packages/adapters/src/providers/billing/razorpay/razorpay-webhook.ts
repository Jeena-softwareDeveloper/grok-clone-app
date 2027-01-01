import { createHmac, timingSafeEqual } from "node:crypto";
import { readNoteString } from "./razorpay-records.js";

/** Checkout ids this customer created, so sync reads those records instead of the account-wide lists. */
interface RazorpayCheckoutStore {
  list(customerId: string): Promise<readonly string[]>;
  remember(customerId: string, ids: readonly string[]): Promise<void>;
}

export interface RazorpayBillingConfig {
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

const syncEventPrefixes = [
  "subscription.",
  "payment.captured",
  "payment.failed",
  "payment_link.paid",
  "qr_code.credited",
  "order.paid",
  "refund.",
];

export function parseRazorpayWebhook(
  secret: string,
  rawBody: string,
  headers: Headers,
): { customerId: string } | { paymentId: string } | "ignored" | null {
  const sig = headers.get("x-razorpay-signature")?.trim();
  if (!sig) return null;
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"));
  const candidate = Buffer.from(sig);
  if (candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) return null;

  let payload: {
    event?: unknown;
    payload?: {
      subscription?: {
        entity?: { customer_id?: string; notes?: Record<string, string | number | null> };
      };
      payment?: {
        entity?: {
          id?: string;
          customer_id?: string;
          notes?: Record<string, string | number | null>;
        };
      };
      payment_link?: {
        entity?: { customer_id?: string; notes?: Record<string, string | number | null> };
      };
      qr_code?: {
        entity?: { customer_id?: string; notes?: Record<string, string | number | null> };
      };
      order?: {
        entity?: {
          id?: string;
          customer_id?: string;
          notes?: Record<string, string | number | null>;
        };
      };
    };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return "ignored";
  }
  const event = typeof payload.event === "string" ? payload.event : "";
  if (!syncEventPrefixes.some((prefix) => event.startsWith(prefix))) return "ignored";

  const sub = payload.payload?.subscription?.entity;
  const link = payload.payload?.payment_link?.entity;
  const qr = payload.payload?.qr_code?.entity;
  const order = payload.payload?.order?.entity;
  const pay = payload.payload?.payment?.entity;
  const customerId =
    readNoteString(sub?.notes, "customerId") ??
    readNoteString(link?.notes, "customerId") ??
    readNoteString(qr?.notes, "customerId") ??
    readNoteString(order?.notes, "customerId") ??
    readNoteString(pay?.notes, "customerId") ??
    sub?.customer_id ??
    qr?.customer_id ??
    order?.customer_id ??
    pay?.customer_id;
  if (customerId) return { customerId };
  if (typeof pay?.id === "string" && pay.id) return { paymentId: pay.id };
  const orderId = typeof order?.id === "string" ? order.id : undefined;
  if (orderId) return { paymentId: orderId };
  return "ignored";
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
