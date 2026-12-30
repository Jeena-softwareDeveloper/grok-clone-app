import { generateKeyPairSync } from "node:crypto";
import { ClientError } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { GooglePlayPurchases, parsePlayServiceAccount } from "./google-play-purchases.js";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const account = parsePlayServiceAccount(
  JSON.stringify({
    client_email: "play@example.test",
    private_key: pem,
    token_uri: "https://oauth2.googleapis.com/token",
  }),
);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function client(handler: (url: string) => Response) {
  return new GooglePlayPurchases({
    packageName: "com.jeenora.desk",
    serviceAccount: account,
    now: () => new Date("2026-12-30T00:00:00.000Z"),
    fetch: async (input) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return json({ access_token: "tok", expires_in: 3600 });
      }
      if (url.includes("/orders/")) {
        return json({ createTime: "2026-12-20T00:00:00.000Z" });
      }
      return handler(url);
    },
  });
}

describe("GooglePlayPurchases", () => {
  it("rejects an unpaid subscription", async () => {
    const play = client(() =>
      json({
        subscriptionState: "SUBSCRIPTION_STATE_PENDING",
        lineItems: [{ productId: "pro_monthly", latestSuccessfulOrderId: "GPA.1" }],
      }),
    );
    await expect(play.read("pro_monthly", "token-1", "subscription")).rejects.toEqual(
      new ClientError("BAD_REQUEST", "This Play purchase is not paid"),
    );
  });

  it("rejects an expired subscription", async () => {
    const play = client(() =>
      json({
        subscriptionState: "SUBSCRIPTION_STATE_EXPIRED",
        startTime: "2026-11-01T00:00:00.000Z",
        lineItems: [
          {
            productId: "pro_monthly",
            expiryTime: "2026-12-01T00:00:00.000Z",
            latestSuccessfulOrderId: "GPA.1",
          },
        ],
      }),
    );
    await expect(play.read("pro_monthly", "token-1", "subscription")).rejects.toEqual(
      new ClientError("BAD_REQUEST", "This Play purchase has expired"),
    );
  });

  it("rejects an unpaid one-time credit pack", async () => {
    const play = client(() =>
      json({
        purchaseState: 2,
        consumptionState: 0,
        orderId: "GPA.2",
        purchaseTimeMillis: "1767052800000",
      }),
    );
    await expect(play.read("credits_inr_299", "token-2", "one_time")).rejects.toEqual(
      new ClientError("BAD_REQUEST", "This Play purchase is not paid"),
    );
  });

  it("uses the latest order time for a renewed subscription", async () => {
    const play = client(() =>
      json({
        subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
        startTime: "2026-10-01T00:00:00.000Z",
        lineItems: [
          {
            productId: "pro_monthly",
            expiryTime: "2027-01-20T00:00:00.000Z",
            latestSuccessfulOrderId: "GPA.RENEW",
          },
        ],
      }),
    );
    await expect(play.read("pro_monthly", "token-renew", "subscription")).resolves.toMatchObject({
      orderId: "GPA.RENEW",
      purchasedAt: new Date("2026-12-20T00:00:00.000Z"),
    });
  });

  it("reports a consumed one-time credit pack so a first grant can refuse it", async () => {
    const play = client(() =>
      json({
        purchaseState: 0,
        consumptionState: 1,
        orderId: "GPA.3",
        purchaseTimeMillis: "1767052800000",
        acknowledgementState: 1,
      }),
    );
    await expect(play.read("credits_inr_299", "token-3", "one_time")).resolves.toMatchObject({
      orderId: "GPA.3",
      consumed: true,
    });
  });
});
