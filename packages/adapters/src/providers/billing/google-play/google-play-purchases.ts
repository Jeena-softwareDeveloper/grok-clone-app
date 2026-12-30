import { createPrivateKey, createSign } from "node:crypto";
import { PLAY_PACKAGE_NAME } from "@rakazo/contracts";
import { ClientError, readBoundedJsonResponse } from "@rakazo/core";

const PLAY_SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API_BASE = "https://androidpublisher.googleapis.com/androidpublisher/v3";
const MAX_RESPONSE_BYTES = 1 * 1024 * 1024;
const TOKEN_REFRESH_MARGIN_MS = 60_000;

const PAID_SUBSCRIPTION_STATES = new Set([
  "SUBSCRIPTION_STATE_ACTIVE",
  "SUBSCRIPTION_STATE_CANCELED",
]);

type PlayServiceAccount = {
  clientEmail: string;
  privateKey: string;
  tokenUri: string;
};

type PlayPurchaseKind = "subscription" | "one_time";

export type PlayVerifiedPurchase = {
  kind: PlayPurchaseKind;
  productId: string;
  purchaseToken: string;
  orderId: string;
  purchasedAt: Date;
  expiresAt: Date | null;
  acknowledged: boolean;
  consumed: boolean;
};

export type PlayPurchaseReader = {
  read(
    productId: string,
    purchaseToken: string,
    kind: PlayPurchaseKind,
  ): Promise<PlayVerifiedPurchase>;
  acknowledge(purchase: PlayVerifiedPurchase): Promise<void>;
  consume(purchase: PlayVerifiedPurchase): Promise<void>;
};

type PlayPurchasesConfig = {
  packageName?: string;
  serviceAccount: PlayServiceAccount;
  fetch?: typeof fetch;
  now?: () => Date;
};

type CachedToken = { accessToken: string; expiresAt: number };

/** Parses a Google service-account JSON key used for the Play Developer API. */
export function parsePlayServiceAccount(raw: string): PlayServiceAccount {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new Error("Play service account must be JSON", { cause });
  }
  if (!parsed || typeof parsed !== "object") throw new Error("Play service account must be JSON");
  const record = parsed as Record<string, unknown>;
  const clientEmail = typeof record.client_email === "string" ? record.client_email.trim() : "";
  const privateKey = typeof record.private_key === "string" ? record.private_key : "";
  const tokenUri =
    typeof record.token_uri === "string" && record.token_uri.trim()
      ? record.token_uri.trim()
      : TOKEN_URL;
  if (!clientEmail || !privateKey.includes("BEGIN PRIVATE KEY")) {
    throw new Error("Play service account needs client_email and private_key");
  }
  return { clientEmail, privateKey, tokenUri };
}

export function playBillingConfigFromEnv(env: {
  playServiceAccountJson?: string;
  playPackageName?: string;
}): { packageName: string; serviceAccount: PlayServiceAccount } | undefined {
  const json = env.playServiceAccountJson?.trim();
  if (!json) return undefined;
  return {
    packageName: env.playPackageName?.trim() || PLAY_PACKAGE_NAME,
    serviceAccount: parsePlayServiceAccount(json),
  };
}

export class GooglePlayPurchases implements PlayPurchaseReader {
  private readonly packageName: string;
  private readonly serviceAccount: PlayServiceAccount;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private cachedToken: CachedToken | undefined;

  constructor(config: PlayPurchasesConfig) {
    this.packageName = config.packageName?.trim() || PLAY_PACKAGE_NAME;
    this.serviceAccount = config.serviceAccount;
    this.fetchImpl = config.fetch ?? fetch;
    this.now = config.now ?? (() => new Date());
  }

  async read(
    productId: string,
    purchaseToken: string,
    kind: PlayPurchaseKind,
  ): Promise<PlayVerifiedPurchase> {
    return kind === "subscription"
      ? this.readSubscription(productId, purchaseToken)
      : this.readProduct(productId, purchaseToken);
  }

  async acknowledge(purchase: PlayVerifiedPurchase): Promise<void> {
    if (purchase.acknowledged) return;
    const path =
      purchase.kind === "subscription"
        ? `/applications/${enc(this.packageName)}/purchases/subscriptions/${enc(purchase.productId)}/tokens/${enc(purchase.purchaseToken)}:acknowledge`
        : `/applications/${enc(this.packageName)}/purchases/products/${enc(purchase.productId)}/tokens/${enc(purchase.purchaseToken)}:acknowledge`;
    await this.request(path, { method: "POST", body: {} });
  }

  async consume(purchase: PlayVerifiedPurchase): Promise<void> {
    if (purchase.kind !== "one_time" || purchase.consumed) return;
    const path = `/applications/${enc(this.packageName)}/purchases/products/${enc(purchase.productId)}/tokens/${enc(purchase.purchaseToken)}:consume`;
    await this.request(path, { method: "POST", body: {} });
  }

  private async readSubscription(
    productId: string,
    purchaseToken: string,
  ): Promise<PlayVerifiedPurchase> {
    const body = await this.request(
      `/applications/${enc(this.packageName)}/purchases/subscriptionsv2/tokens/${enc(purchaseToken)}`,
    );
    const state = stringField(body, "subscriptionState");
    const line = subscriptionLine(body, productId);
    if (!line)
      throw new ClientError("BAD_REQUEST", "This Play purchase is for a different product");
    const expiresAt = dateField(line.expiryTime);
    if (
      state === "SUBSCRIPTION_STATE_PENDING" ||
      state === "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED"
    ) {
      throw new ClientError("BAD_REQUEST", "This Play purchase is not paid");
    }
    if (
      state === "SUBSCRIPTION_STATE_EXPIRED" ||
      (expiresAt !== null && expiresAt.getTime() <= this.now().getTime())
    ) {
      throw new ClientError("BAD_REQUEST", "This Play purchase has expired");
    }
    if (!PAID_SUBSCRIPTION_STATES.has(state ?? "")) {
      throw new ClientError("BAD_REQUEST", "This Play purchase is not paid");
    }
    const orderId = stringField(line, "latestSuccessfulOrderId");
    if (!orderId) throw new ClientError("BAD_REQUEST", "This Play purchase is not paid");
    return {
      kind: "subscription",
      productId,
      purchaseToken,
      orderId,
      purchasedAt: await this.orderCreatedAt(orderId),
      expiresAt,
      acknowledged:
        stringField(body, "acknowledgementState") === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
      consumed: false,
    };
  }

  /** `startTime` is the original grant; the latest order's createTime is this period's payment. */
  private async orderCreatedAt(orderId: string): Promise<Date> {
    const order = await this.request(
      `/applications/${enc(this.packageName)}/orders/${enc(orderId)}`,
    );
    return dateField(order.createTime) ?? this.now();
  }

  private async readProduct(
    productId: string,
    purchaseToken: string,
  ): Promise<PlayVerifiedPurchase> {
    const body = await this.request(
      `/applications/${enc(this.packageName)}/purchases/products/${enc(productId)}/tokens/${enc(purchaseToken)}`,
    );
    const purchaseState = numberField(body, "purchaseState");
    if (purchaseState === 2) throw new ClientError("BAD_REQUEST", "This Play purchase is not paid");
    if (purchaseState !== 0) throw new ClientError("BAD_REQUEST", "This Play purchase is not paid");
    const consumed = numberField(body, "consumptionState") === 1;
    const orderId = stringField(body, "orderId");
    if (!orderId) throw new ClientError("BAD_REQUEST", "This Play purchase is not paid");
    const purchasedAtMs = Number(
      stringField(body, "purchaseTimeMillis") ?? numberField(body, "purchaseTimeMillis"),
    );
    return {
      kind: "one_time",
      productId,
      purchaseToken,
      orderId,
      purchasedAt: Number.isFinite(purchasedAtMs) ? new Date(purchasedAtMs) : this.now(),
      expiresAt: null,
      acknowledged: numberField(body, "acknowledgementState") === 1,
      consumed,
    };
  }

  private async request(
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<Record<string, unknown>> {
    const token = await this.accessToken();
    const response = await this.fetchImpl(`${API_BASE}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    if (response.status === 404) {
      throw new ClientError("BAD_REQUEST", "This Play purchase token is not valid");
    }
    if (response.status === 400 && init.method === "POST") {
      // Already acknowledged or consumed purchases are retried safely.
      return {};
    }
    if (!response.ok) {
      throw new ClientError("SERVICE_UNAVAILABLE", "Could not verify the Play purchase");
    }
    if (response.status === 204) return {};
    const length = response.headers.get("content-length");
    if (length === "0") return {};
    const body = await readBoundedJsonResponse<Record<string, unknown>>(
      response,
      MAX_RESPONSE_BYTES,
    );
    return body && typeof body === "object" ? body : {};
  }

  private async accessToken(): Promise<string> {
    const now = this.now().getTime();
    if (this.cachedToken && this.cachedToken.expiresAt - TOKEN_REFRESH_MARGIN_MS > now) {
      return this.cachedToken.accessToken;
    }
    const assertion = signServiceAccountJwt(this.serviceAccount, this.now());
    const response = await this.fetchImpl(this.serviceAccount.tokenUri, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
    if (!response.ok) {
      throw new ClientError("SERVICE_UNAVAILABLE", "Could not verify the Play purchase");
    }
    const body = await readBoundedJsonResponse<{ access_token?: string; expires_in?: number }>(
      response,
      MAX_RESPONSE_BYTES,
    );
    if (!body.access_token) {
      throw new ClientError("SERVICE_UNAVAILABLE", "Could not verify the Play purchase");
    }
    const lifetimeMs = Math.max(60, body.expires_in ?? 3600) * 1000;
    this.cachedToken = { accessToken: body.access_token, expiresAt: now + lifetimeMs };
    return body.access_token;
  }
}

function signServiceAccountJwt(account: PlayServiceAccount, now: Date): string {
  const iat = Math.floor(now.getTime() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: PLAY_SCOPE,
      aud: account.tokenUri,
      iat,
      exp: iat + 3600,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const key = createPrivateKey(account.privateKey.replace(/\\n/g, "\n"));
  return `${signingInput}.${base64url(signer.sign(key))}`;
}

function subscriptionLine(
  body: Record<string, unknown>,
  productId: string,
): Record<string, unknown> | undefined {
  const items = Array.isArray(body.lineItems) ? body.lineItems : [];
  return items.find(
    (item): item is Record<string, unknown> =>
      Boolean(item) &&
      typeof item === "object" &&
      (item as { productId?: unknown }).productId === productId,
  );
}

function stringField(body: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = body?.[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function numberField(body: Record<string, unknown>, key: string): number | undefined {
  const value = body[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value)))
    return Number(value);
  return undefined;
}

function dateField(value: unknown): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}
