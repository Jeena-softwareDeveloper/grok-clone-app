import { createHmac } from "node:crypto";
import sharp from "sharp";
import { renderSVG } from "uqr";
import { describe, expect, it, vi } from "vitest";
import {
  mapRazorpaySubscriptionStatus,
  parseRazorpayWebhook,
  RazorpayBillingProvider,
  razorpayBillingConfigFromEnv,
} from "./razorpay-billing.js";

function signBody(secret: string, rawBody: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

describe("RazorpayBillingProvider", () => {
  it("parses env config only when complete", () => {
    expect(razorpayBillingConfigFromEnv({})).toBeUndefined();
    expect(() => razorpayBillingConfigFromEnv({ razorpayKeyId: "rzp_test_1" })).toThrow(
      /RAZORPAY_KEY_SECRET/,
    );
    expect(
      razorpayBillingConfigFromEnv({
        razorpayKeyId: "rzp_test_1",
        razorpayKeySecret: "sec_1",
        razorpayWebhookSecret: "whsec_1",
      }),
    ).toMatchObject({ keyId: "rzp_test_1", keySecret: "sec_1", webhookSecret: "whsec_1" });
  });

  it("maps Razorpay subscription statuses cleanly", () => {
    expect(mapRazorpaySubscriptionStatus("active")).toBe("active");
    expect(mapRazorpaySubscriptionStatus("authenticated")).toBe("incomplete");
    expect(mapRazorpaySubscriptionStatus("halted")).toBe("past_due");
    expect(mapRazorpaySubscriptionStatus("cancelled")).toBe("canceled");
  });

  it("creates customers, credit orders, subscriptions, and executes refunds", async () => {
    const upiQrPayload = "upi://pay?pa=desk@razorpay&am=500.00&tr=qr_1";
    const qrPoster = await sharp(Buffer.from(renderSVG(upiQrPayload)))
      .png()
      .toBuffer();
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (target === "https://rzp.io/i/qr_1.png") {
        return new Response(new Uint8Array(qrPoster), { status: 200 });
      }
      if (target.endsWith("/v1/customers")) {
        return new Response(JSON.stringify({ id: "cust_rzp_1" }), { status: 200 });
      }
      if (target.includes("/v1/subscriptions") && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (target.endsWith("/v1/orders") && init?.method === "POST") {
        return new Response(JSON.stringify({ id: "order_1", amount: 50000, currency: "INR" }), {
          status: 200,
        });
      }
      if (target.endsWith("/v1/payment_links")) {
        return new Response(
          JSON.stringify({ id: "plink_1", short_url: "https://rzp.io/i/plink_1" }),
          { status: 200 },
        );
      }
      if (target.endsWith("/v1/payments/qr_codes")) {
        return new Response(
          JSON.stringify({
            id: "qr_1",
            image_url: "https://rzp.io/i/qr_1.png",
            status: "active",
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/v1/subscriptions") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            id: "sub_rzp_1",
            status: "created",
            short_url: "https://rzp.io/i/sub_1",
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/v1/payments/pay_123/refund")) {
        return new Response(
          JSON.stringify({
            id: "rfnd_1",
            payment_id: "pay_123",
            amount: 49900,
            status: "processed",
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });

    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      defaultPlanId: "plan_pro_inr",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
    });

    expect(await provider.createCustomer({ email: "a@b.com", organizationId: "org_1" })).toEqual({
      customerId: "cust_rzp_1",
    });

    expect(
      await provider.createCreditCheckout({
        customerId: "cust_rzp_1",
        amountCents: 50000,
        monthly: false,
        currency: "INR",
        successUrl: "https://app.example.com/api/v1/billing/return",
        cancelUrl: "https://app.example.com/app",
      }),
    ).toEqual({
      id: "order_1",
      url: "https://rzp.io/i/plink_1",
      checkout: {
        keyId: "rzp_test_123",
        orderId: "order_1",
        amountMinor: 50000,
        currency: "INR",
        name: "AI Workspace Credits",
        qrCodeId: "qr_1",
        qrImageUrl: "https://rzp.io/i/qr_1.png",
        upiQrPayload,
      },
    });

    expect(
      await provider.createByokCheckout({
        customerId: "cust_rzp_1",
        amountCents: 49900,
        amountMinor: 49900,
        tier: "pro",
        interval: "month",
        currency: "INR",
        successUrl: "https://app.example.com/api/v1/billing/return",
        cancelUrl: "https://app.example.com/app",
      }),
    ).toEqual({
      id: "sub_rzp_1",
      url: "https://rzp.io/i/sub_1",
      checkout: {
        keyId: "rzp_test_123",
        subscriptionId: "sub_rzp_1",
        name: "Plan (pro)",
        amountMinor: 49900,
        currency: "INR",
      },
    });

    expect(
      await provider.refundPayment({
        paymentId: "pay_123",
        amountMinor: 49900,
        reason: "requested_by_customer",
        idempotencyKey: "rfnd_key_1",
      }),
    ).toEqual({ refundId: "rfnd_1", amountMinor: 49900, status: "processed" });
  });

  it("keeps the QR poster when its image cannot be read", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.endsWith("/v1/orders")) {
        return new Response(JSON.stringify({ id: "order_3", amount: 1000, currency: "INR" }));
      }
      if (target.endsWith("/v1/payment_links")) {
        return new Response(JSON.stringify({ id: "plink_3", short_url: "https://rzp.io/i/p3" }));
      }
      if (target.endsWith("/v1/payments/qr_codes")) {
        return new Response(JSON.stringify({ id: "qr_3", image_url: "https://rzp.io/i/qr_3" }));
      }
      return new Response("not an image", { status: 200 });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
    });

    const session = await provider.createCreditCheckout({
      customerId: "cust_rzp_1",
      amountCents: 1000,
      monthly: false,
      currency: "INR",
      successUrl: "https://app.example.com/api/v1/billing/return",
      cancelUrl: "https://app.example.com/app",
    });

    expect(session.checkout).toMatchObject({
      qrCodeId: "qr_3",
      qrImageUrl: "https://rzp.io/i/qr_3",
    });
    expect(session.checkout).not.toHaveProperty("upiQrPayload");
  });

  it("keeps the credit checkout when Razorpay cannot create a UPI QR", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith("/v1/orders") && init?.method === "POST") {
        return new Response(JSON.stringify({ id: "order_2", amount: 1000, currency: "INR" }), {
          status: 200,
        });
      }
      if (target.endsWith("/v1/payment_links")) {
        return new Response(
          JSON.stringify({ id: "plink_2", short_url: "https://rzp.io/i/plink_2" }),
          { status: 200 },
        );
      }
      if (target.endsWith("/v1/payments/qr_codes")) {
        return new Response(
          JSON.stringify({ error: { description: "QR Codes are not enabled" } }),
          {
            status: 400,
          },
        );
      }
      return new Response("{}", { status: 404 });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
    });

    await expect(
      provider.createCreditCheckout({
        customerId: "cust_rzp_1",
        amountCents: 1000,
        monthly: false,
        currency: "INR",
        successUrl: "https://app.example.com/api/v1/billing/return",
        cancelUrl: "https://app.example.com/app",
      }),
    ).resolves.toEqual({
      id: "order_2",
      url: "https://rzp.io/i/plink_2",
      checkout: {
        keyId: "rzp_test_123",
        orderId: "order_2",
        amountMinor: 1000,
        currency: "INR",
        name: "AI Workspace Credits",
      },
    });
  });

  it("verifies HMAC webhook signatures and ignores unknown events", () => {
    const secret = "whsec_test_rzp";
    const body = JSON.stringify({
      event: "subscription.charged",
      payload: {
        subscription: { entity: { id: "sub_1", notes: { customerId: "cust_rzp_1" } } },
      },
    });
    const validHeaders = new Headers({ "x-razorpay-signature": signBody(secret, body) });
    expect(parseRazorpayWebhook(secret, body, validHeaders)).toEqual({ customerId: "cust_rzp_1" });

    const invalidHeaders = new Headers({ "x-razorpay-signature": "bad_sig" });
    expect(parseRazorpayWebhook(secret, body, invalidHeaders)).toBeNull();

    const qrBody = JSON.stringify({
      event: "qr_code.credited",
      payload: {
        qr_code: { entity: { id: "qr_1", notes: { customerId: "cust_rzp_1" } } },
      },
    });
    expect(
      parseRazorpayWebhook(
        secret,
        qrBody,
        new Headers({ "x-razorpay-signature": signBody(secret, qrBody) }),
      ),
    ).toEqual({ customerId: "cust_rzp_1" });

    const capturedBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: { entity: { id: "pay_1", notes: [] } },
      },
    });
    expect(
      parseRazorpayWebhook(
        secret,
        capturedBody,
        new Headers({ "x-razorpay-signature": signBody(secret, capturedBody) }),
      ),
    ).toEqual({ paymentId: "pay_1" });

    const ignoredBody = JSON.stringify({ event: "payment.failed", payload: {} });
    expect(
      parseRazorpayWebhook(
        secret,
        ignoredBody,
        new Headers({ "x-razorpay-signature": signBody(secret, ignoredBody) }),
      ),
    ).toBe("ignored");

    const orderBody = JSON.stringify({
      event: "order.paid",
      payload: {
        order: { entity: { id: "order_1", notes: { customerId: "cust_rzp_1" } } },
        payment: { entity: { id: "pay_1" } },
      },
    });
    expect(
      parseRazorpayWebhook(
        secret,
        orderBody,
        new Headers({ "x-razorpay-signature": signBody(secret, orderBody) }),
      ),
    ).toEqual({ customerId: "cust_rzp_1" });

    const emptyOrderBody = JSON.stringify({
      event: "order.paid",
      payload: {
        order: { entity: { id: "order_1", notes: [] } },
      },
    });
    expect(
      parseRazorpayWebhook(
        secret,
        emptyOrderBody,
        new Headers({ "x-razorpay-signature": signBody(secret, emptyOrderBody) }),
      ),
    ).toEqual({ paymentId: "order_1" });
  });

  it("syncs a failed payment and cancels at the cycle end, shown as cancelling", async () => {
    const secret = "whsec_test_rzp";
    const failed = JSON.stringify({
      event: "payment.failed",
      payload: { payment: { entity: { id: "pay_9", notes: { customerId: "cust_rzp_1" } } } },
    });
    expect(
      parseRazorpayWebhook(
        secret,
        failed,
        new Headers({ "x-razorpay-signature": signBody(secret, failed) }),
      ),
    ).toEqual({ customerId: "cust_rzp_1" });

    let scheduled = false;
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (init?.method === "POST" && target.endsWith("/v1/subscriptions/sub_1/cancel")) {
        calls.push(String(init.body));
        scheduled = true;
        return new Response("{}", { status: 200 });
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "sub_1",
              status: "active",
              notes: { customerId: "cust_rzp_1" },
              has_scheduled_changes: scheduled,
            },
          ],
        }),
        { status: 200 },
      );
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_1",
      keySecret: "sec_1",
      webhookSecret: secret,
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect((await provider.getCustomerSubscription("cust_rzp_1"))?.cancelAtPeriodEnd).toBe(false);
    await provider.endByokPlans("cust_rzp_1");
    await provider.endByokPlans("cust_rzp_1");
    expect(calls).toEqual([JSON.stringify({ cancel_at_cycle_end: 1 })]);
    expect((await provider.getCustomerSubscription("cust_rzp_1"))?.cancelAtPeriodEnd).toBe(true);
    expect("resumeByokPlans" in provider).toBe(false);
  });

  it("credits a captured order payment from the order notes", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("/v1/payments?count=100")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "pay_1",
                amount: 49900,
                currency: "INR",
                status: "captured",
                order_id: "order_1",
                created_at: 1_700_000_000,
                notes: [],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (target.includes("/v1/orders?count=100")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "order_other",
                amount: 100,
                currency: "INR",
                notes: [],
              },
              {
                id: "order_1",
                amount: 49900,
                currency: "INR",
                notes: { customerId: "cust_rzp_1", creditPurchase: "true", planId: "plan_pro" },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/v1/payments/pay_1")) {
        return new Response(
          JSON.stringify({
            id: "pay_1",
            amount: 49900,
            currency: "INR",
            status: "captured",
            order_id: "order_1",
            created_at: 1_700_000_000,
            notes: [],
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/v1/orders/order_1")) {
        return new Response(
          JSON.stringify({
            id: "order_1",
            amount: 49900,
            currency: "INR",
            notes: { customerId: "cust_rzp_1", creditPurchase: "true", planId: "plan_pro" },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });

    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
    });

    expect(await provider.listCustomerPayments("cust_rzp_1")).toEqual([
      {
        id: "pay_1",
        orderId: "order_1",
        invoiceId: null,
        amountMinor: 49900,
        refundedMinor: 0,
        currency: "inr",
        status: "captured",
        kind: "credit_pack",
        planId: "plan_pro",
        refundId: null,
        createdAt: new Date(1_700_000_000 * 1000),
      },
    ]);
    expect(await provider.customerForPayment("pay_1")).toBe("cust_rzp_1");
    expect(await provider.customerForPayment("order_1")).toBe("cust_rzp_1");
  });

  it("reads a captured plan payment from the checkout order when the payment list misses it", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("/v1/payments?count=100")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (target.includes("/v1/orders?count=100")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "order_1",
                amount: 1000,
                currency: "INR",
                notes: { customerId: "cust_rzp_1", creditPurchase: "true", planId: "pro" },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/v1/orders/order_1/payments")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "pay_1",
                amount: 1000,
                currency: "INR",
                status: "captured",
                order_id: "order_1",
                created_at: 1_700_000_000,
                notes: [],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/v1/orders/order_1")) {
        return new Response(
          JSON.stringify({
            id: "order_1",
            amount: 1000,
            currency: "INR",
            notes: { customerId: "cust_rzp_1", creditPurchase: "true", planId: "pro" },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });

    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
    });

    expect(await provider.listCustomerPayments("cust_rzp_1")).toEqual([
      {
        id: "pay_1",
        orderId: "order_1",
        invoiceId: null,
        amountMinor: 1000,
        refundedMinor: 0,
        currency: "inr",
        status: "captured",
        kind: "credit_pack",
        planId: "pro",
        refundId: null,
        createdAt: new Date(1_700_000_000 * 1000),
      },
    ]);
  });

  it("finds a customer payment that is not on the first Razorpay list page", async () => {
    const filler = Array.from({ length: 100 }, (_, index) => ({
      id: `pay_other_${index}`,
      amount: 100,
      currency: "INR",
      status: "captured",
      created_at: 1_700_000_000,
      notes: { customerId: "cust_other" },
    }));
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("/v1/payments?count=100&skip=100")) {
        return Response.json({
          items: [
            {
              id: "pay_later",
              amount: 49900,
              currency: "INR",
              status: "captured",
              created_at: 1_700_000_100,
              notes: { customerId: "cust_rzp_1", creditPurchase: "true", planId: "pro" },
            },
          ],
        });
      }
      if (target.includes("/v1/payments?count=100")) {
        return Response.json({ items: filler });
      }
      if (
        target.includes("/v1/orders?count=100") ||
        target.includes("/v1/subscriptions?count=100")
      ) {
        return Response.json({ items: [] });
      }
      return new Response("{}", { status: 404 });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
    });

    expect(await provider.listCustomerPayments("cust_rzp_1")).toEqual([
      expect.objectContaining({ id: "pay_later", planId: "pro", status: "captured" }),
    ]);
  });

  it("reads a subscription payment's plan, customer and interval from its subscription", async () => {
    const payment = (id: string, invoiceId: string) => ({
      id,
      amount: 499_000,
      currency: "INR",
      status: "captured",
      invoice_id: invoiceId,
      customer_id: "cust_checkout",
      created_at: 1_700_000_000,
      notes: [],
    });
    const subscription = {
      id: "sub_1",
      status: "active",
      notes: { customerId: "cust_rzp_1", tier: "pro", interval: "year", planId: "pro" },
    };
    const older = {
      id: "sub_0",
      status: "cancelled",
      notes: { customerId: "cust_rzp_1", tier: "standard", interval: "month" },
    };
    const routes: Record<string, unknown> = {
      "/v1/payments?count=100": { items: [payment("pay_old", "inv_0")] },
      "/v1/orders?count=100": { items: [] },
      "/v1/subscriptions?count=100": { items: [subscription] },
      "/v1/invoices?subscription_id=sub_1&count=100": {
        items: [{ id: "inv_1", subscription_id: "sub_1", payment_id: "pay_1" }],
      },
      "/v1/payments/pay_1": payment("pay_1", "inv_1"),
      "/v1/invoices/inv_1": { id: "inv_1", subscription_id: "sub_1", payment_id: "pay_1" },
      "/v1/subscriptions/sub_1": subscription,
      "/v1/invoices/inv_0": { id: "inv_0", subscription_id: "sub_0", payment_id: "pay_old" },
      "/v1/subscriptions/sub_0": older,
    };
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = new URL(String(url));
      const body = routes[`${target.pathname}${target.search}`];
      return body ? Response.json(body) : new Response("{}", { status: 404 });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
    });

    const payments = await provider.listCustomerPayments("cust_rzp_1");
    expect(payments).toHaveLength(2);
    expect(payments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "pay_1", planId: "pro", interval: "year" }),
        expect.objectContaining({ id: "pay_old", planId: "base", interval: "month" }),
      ]),
    );
    expect(await provider.customerForPayment("pay_1")).toBe("cust_rzp_1");
  });

  it("creates a provider plan at a chosen plan's price instead of the default", async () => {
    const bodies: Record<string, unknown> = {};
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const { pathname } = new URL(String(url));
      if (init?.method !== "POST") return Response.json({ items: [] });
      bodies[pathname] = JSON.parse(String(init.body));
      return pathname === "/v1/plans"
        ? Response.json({ id: "plan_new", item: { amount: 149_900, currency: "INR" } })
        : Response.json({ id: "sub_1", status: "created", short_url: "https://rzp.io/i/sub_1" });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      defaultPlanId: "plan_default",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
    });
    await provider.createByokCheckout({
      customerId: "cust_rzp_1",
      amountCents: 1500,
      amountMinor: 149_900,
      tier: "max",
      planId: "max",
      currency: "INR",
      successUrl: "https://app.example.com/api/v1/billing/return",
      cancelUrl: "https://app.example.com/app",
    });
    expect(bodies["/v1/plans"]).toMatchObject({ item: { amount: 149_900 } });
    expect(bodies["/v1/subscriptions"]).toMatchObject({ plan_id: "plan_new" });
  });

  it("syncs a customer from stored checkout ids instead of the account-wide lists", async () => {
    const seen: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = new URL(String(url));
      seen.push(`${target.pathname}${target.search}`);
      if (target.pathname === "/v1/orders/order_1") {
        return Response.json({
          id: "order_1",
          amount: 49900,
          currency: "INR",
          notes: { customerId: "cust_rzp_1", creditPurchase: "true", planId: "pro" },
        });
      }
      if (target.pathname === "/v1/orders/order_1/payments") {
        return Response.json({
          items: [
            {
              id: "pay_1",
              amount: 49900,
              currency: "INR",
              status: "captured",
              order_id: "order_1",
              created_at: 1_700_000_000,
              notes: [],
            },
          ],
        });
      }
      return new Response("{}", { status: 404 });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
      checkouts: {
        list: async () => ["order_1"],
        remember: async () => undefined,
      },
    });

    expect(await provider.listCustomerPayments("cust_rzp_1")).toEqual([
      expect.objectContaining({ id: "pay_1", orderId: "order_1", planId: "pro" }),
    ]);
    expect(seen).not.toContain("/v1/payments?count=100");
    expect(seen).not.toContain("/v1/orders?count=100");
  });

  it("finds a payment made through a stored QR code or payment link", async () => {
    const seen: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = new URL(String(url));
      seen.push(`${target.pathname}${target.search}`);
      if (target.pathname === "/v1/payment_links/plink_1") {
        return Response.json({
          id: "plink_1",
          short_url: "https://rzp.io/i/plink_1",
          notes: { customerId: "cust_rzp_1", creditPurchase: "true", planId: "pro" },
          payments: [{ payment_id: "pay_link" }],
        });
      }
      if (target.pathname === "/v1/payments/pay_link") {
        return Response.json({
          id: "pay_link",
          amount: 49900,
          currency: "INR",
          status: "captured",
          created_at: 1_700_000_000,
          notes: [],
        });
      }
      if (target.pathname === "/v1/payments/qr_codes/qr_1") {
        return Response.json({
          id: "qr_1",
          image_url: "https://rzp.io/i/qr_1.png",
          notes: { customerId: "cust_rzp_1", creditPurchase: "true", planId: "pro" },
        });
      }
      if (
        `${target.pathname}${target.search}` === "/v1/payments/qr_codes/qr_1/payments?count=100"
      ) {
        return Response.json({
          items: [
            {
              id: "pay_qr",
              amount: 49900,
              currency: "INR",
              status: "captured",
              created_at: 1_700_000_100,
              notes: [],
            },
          ],
        });
      }
      return new Response("{}", { status: 404 });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
      checkouts: {
        list: async () => ["plink_1", "qr_1"],
        remember: async () => undefined,
      },
    });

    expect(await provider.listCustomerPayments("cust_rzp_1")).toEqual([
      expect.objectContaining({ id: "pay_link", planId: "pro" }),
      expect.objectContaining({ id: "pay_qr", planId: "pro" }),
    ]);
    expect(seen).not.toContain("/v1/payments?count=100");
  });

  it("still finds a live subscription when only order ids are stored", async () => {
    const remembered: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = new URL(String(url));
      if (`${target.pathname}${target.search}` === "/v1/subscriptions?count=100") {
        return Response.json({
          items: [
            {
              id: "sub_live",
              status: "active",
              created_at: 2,
              notes: { customerId: "cust_rzp_1", planId: "pro" },
            },
          ],
        });
      }
      if (target.pathname === "/v1/subscriptions/sub_live") {
        return Response.json({
          id: "sub_live",
          status: "active",
          created_at: 2,
          notes: { customerId: "cust_rzp_1", planId: "pro" },
        });
      }
      return new Response("{}", { status: 404 });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
      checkouts: {
        list: async () => ["order_1", ...remembered],
        remember: async (_customerId, ids) => {
          remembered.push(...ids);
        },
      },
    });
    await expect(provider.getCustomerSubscription("cust_rzp_1")).resolves.toMatchObject({
      subscriptionId: "sub_live",
      status: "active",
    });
    expect(remembered).toContain("sub_live");
  });

  it("stores the order, payment link and QR ids created for a checkout", async () => {
    const remembered: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const { pathname } = new URL(String(url));
      if (pathname === "/v1/orders" && init?.method === "POST") {
        return Response.json({ id: "order_1", amount: 50000, currency: "INR" });
      }
      if (pathname === "/v1/payment_links" && init?.method === "POST") {
        return Response.json({ id: "plink_1", short_url: "https://rzp.io/i/plink_1" });
      }
      if (pathname === "/v1/payments/qr_codes" && init?.method === "POST") {
        return Response.json({
          id: "qr_1",
          image_url: "https://rzp.io/i/qr_1.png",
        });
      }
      return new Response("{}", { status: 404 });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
      checkouts: {
        list: async () => remembered,
        remember: async (_customerId, ids) => {
          remembered.push(...ids);
        },
      },
    });
    await provider.createCreditCheckout({
      customerId: "cust_rzp_1",
      amountCents: 50000,
      monthly: false,
      currency: "INR",
      successUrl: "https://app.example.com/api/v1/billing/return",
      cancelUrl: "https://app.example.com/app",
    });
    expect(remembered).toEqual(expect.arrayContaining(["order_1", "plink_1", "qr_1"]));
  });

  it("does not retry a refund after a provider error", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 500 }));
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
    });
    await expect(
      provider.refundPayment({
        paymentId: "pay_123",
        amountMinor: 1000,
        idempotencyKey: "rfnd_once",
      }),
    ).rejects.toThrow(/Razorpay HTTP 500/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("closes an abandoned unpaid checkout stored for the customer", async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = new URL(String(url));
      calls.push(`${init?.method ?? "GET"} ${target.pathname}`);
      if (target.pathname === "/v1/subscriptions/sub_open") {
        return Response.json({
          id: "sub_open",
          status: "created",
          notes: { customerId: "cust_rzp_1" },
        });
      }
      if (target.pathname === "/v1/payment_links/plink_1/cancel") {
        return Response.json({ id: "plink_1", status: "cancelled" });
      }
      if (target.pathname === "/v1/subscriptions/sub_open/cancel") {
        return Response.json({ id: "sub_open", status: "cancelled" });
      }
      return new Response("{}", { status: 404 });
    });
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
      checkouts: {
        list: async () => ["plink_1", "sub_open"],
        remember: async () => undefined,
      },
    });
    await provider.expireOpenCheckouts("cust_rzp_1");
    expect(calls).toEqual(
      expect.arrayContaining([
        "POST /v1/payment_links/plink_1/cancel",
        "GET /v1/subscriptions/sub_open",
        "POST /v1/subscriptions/sub_open/cancel",
      ]),
    );
  });

  it("lets a card subscriber start checkout for a different plan", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = new URL(String(url));
      if (target.pathname === "/v1/subscriptions/sub_pro") {
        return Response.json({
          id: "sub_pro",
          status: "active",
          created_at: 1,
          notes: { customerId: "cust_rzp_1", planId: "pro", interval: "month" },
        });
      }
      if (target.pathname === "/v1/plans" && init?.method === "POST") {
        return Response.json({ id: "plan_max", item: { amount: 149_900, currency: "INR" } });
      }
      if (target.pathname === "/v1/subscriptions" && init?.method === "POST") {
        return Response.json({
          id: "sub_max",
          status: "created",
          short_url: "https://rzp.io/i/sub_max",
        });
      }
      return new Response("{}", { status: 404 });
    });
    const remembered: string[] = [];
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_123",
      keySecret: "secret_123",
      webhookSecret: "whsec_123",
      fetch: fetchMock as unknown as typeof fetch,
      sleep: async () => undefined,
      checkouts: {
        list: async () => ["sub_pro", ...remembered],
        remember: async (_customerId, ids) => {
          remembered.push(...ids);
        },
      },
    });
    await expect(
      provider.createByokCheckout({
        customerId: "cust_rzp_1",
        amountCents: 1500,
        amountMinor: 149_900,
        tier: "max",
        planId: "max",
        currency: "INR",
        successUrl: "https://app.example.com/api/v1/billing/return",
        cancelUrl: "https://app.example.com/app",
      }),
    ).resolves.toMatchObject({ id: "sub_max" });
  });
});
