import { createHmac } from "node:crypto";
import type { BillingProvider, SecretStore } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { createConfiguredBillingProvider, refreshBillingProvider } from "./configured-billing.js";

function makeSecrets(map: Record<string, string>): Pick<SecretStore, "load"> {
  return {
    load: vi.fn(async (ciphertext: string) => map[ciphertext] ?? ""),
  };
}

function makePrisma(options: {
  billingProvider?: string | null;
  billingCurrency?: string | null;
  credentials?: Array<{ id: string; provider: string; ciphertext: string }>;
}) {
  return {
    deploymentSettings: {
      findUnique: vi.fn(async () => ({
        billingProvider: options.billingProvider ?? null,
        billingCurrency: options.billingCurrency ?? "inr",
      })),
    },
    deploymentCredential: {
      findMany: vi.fn(async () => options.credentials ?? []),
    },
  } as unknown as Pick<PrismaClient, "deploymentCredential" | "deploymentSettings">;
}

describe("createConfiguredBillingProvider", () => {
  it("reports unconfigured when neither DB credentials nor envFallback are present", async () => {
    const provider = createConfiguredBillingProvider(makePrisma({}), makeSecrets({}));
    expect(await refreshBillingProvider(provider)).toBe(false);
    expect(provider.describe()).toMatchObject({
      id: "unconfigured",
      capabilities: { modelCredits: false },
    });
    expect(provider.createCreditCheckout).toBeUndefined();
    expect(provider.parseWebhook("{}", new Headers())).toBeNull();
    await expect(provider.getPrice()).rejects.toThrow("Billing provider is not configured");
  });

  it("falls back to envFallback when no enabled DB billing credential exists", async () => {
    const envFallback = {
      describe: () => ({
        id: "stripe",
        name: "Stripe",
        capabilities: { trials: true, portal: true, modelCredits: true },
      }),
      getPrice: vi.fn(async () => ({
        amount: 2000,
        currency: "usd",
        interval: "month" as const,
        intervalCount: 1,
      })),
      parseWebhook: vi.fn(() => "ignored" as const),
    } as unknown as BillingProvider;

    const provider = createConfiguredBillingProvider(makePrisma({}), makeSecrets({}), {
      envFallback,
    });
    expect(await refreshBillingProvider(provider)).toBe(true);
    expect(provider.describe().id).toBe("stripe");
    expect(await provider.getPrice()).toMatchObject({ amount: 2000, currency: "usd" });
  });

  it("dynamically loads Razorpay from DeploymentCredential and exposes Razorpay capabilities", async () => {
    let credentials: Array<{ id: string; provider: string; ciphertext: string }> = [];
    const prisma = {
      deploymentSettings: {
        findUnique: vi.fn(async () => ({ billingProvider: "razorpay", billingCurrency: "inr" })),
      },
      deploymentCredential: {
        findMany: vi.fn(async () => credentials),
      },
    } as unknown as Pick<PrismaClient, "deploymentCredential" | "deploymentSettings">;
    const secrets = makeSecrets({
      "cipher-rzp-1": JSON.stringify({
        kind: "api_key",
        key: "rzp_test_123",
        secondary: "rzp_sec_456",
        webhookSecret: "whsec_789",
      }),
    });

    const provider = createConfiguredBillingProvider(prisma, secrets);
    expect(provider.describe().id).toBe("unconfigured");

    credentials = [{ id: "cred-1", provider: "razorpay", ciphertext: "cipher-rzp-1" }];
    expect(await refreshBillingProvider(provider)).toBe(true);
    expect(provider.describe()).toMatchObject({
      id: "razorpay",
      capabilities: { modelCredits: true },
    });
    expect(provider.createCreditCheckout).toBeTypeOf("function");
    expect(provider.refundPayment).toBeTypeOf("function");
    expect(provider.changeByokPlan).toBeUndefined();

    const body = JSON.stringify({
      event: "subscription.activated",
      payload: { subscription: { entity: { id: "sub_1", customer_id: "cust_1" } } },
    });
    const signature = createHmac("sha256", "whsec_789").update(body).digest("hex");
    expect(provider.parseWebhook(body, new Headers({ "x-razorpay-signature": signature }))).toEqual(
      { customerId: "cust_1" },
    );
    expect(
      provider.parseWebhook(body, new Headers({ "x-razorpay-signature": "wrong" })),
    ).toBeNull();
  });

  it("accepts Razorpay Key Secret in secret.key with Key ID (rzp_...) in secret.secondary", async () => {
    const prisma = {
      deploymentSettings: {
        findUnique: vi.fn(async () => ({ billingProvider: "razorpay", billingCurrency: "inr" })),
      },
      deploymentCredential: {
        findMany: vi.fn(async () => [
          { id: "cred-1", provider: "razorpay", ciphertext: "cipher-rzp-swapped" },
        ]),
      },
    } as unknown as Pick<PrismaClient, "deploymentCredential" | "deploymentSettings">;
    const secrets = makeSecrets({
      "cipher-rzp-swapped": JSON.stringify({
        kind: "api_key",
        key: "razorpay_key_secret_abc",
        secondary: "rzp_live_123",
        webhookSecret: "whsec_live",
      }),
    });

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const authHeader = new Headers(init?.headers).get("authorization");
      const decoded = Buffer.from(authHeader?.replace("Basic ", "") ?? "", "base64").toString(
        "utf8",
      );
      expect(decoded).toBe("rzp_live_123:razorpay_key_secret_abc");
      return new Response(JSON.stringify({ id: "cust_swapped" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const provider = createConfiguredBillingProvider(prisma, secrets);
      expect(await refreshBillingProvider(provider)).toBe(true);
      expect(provider.describe().id).toBe("razorpay");
      await expect(
        provider.createCustomer({ email: "a@b.com", organizationId: "org-1" }),
      ).resolves.toEqual({ customerId: "cust_swapped" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
