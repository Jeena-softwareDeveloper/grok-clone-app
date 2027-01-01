import type { BillingProvider, SecretStore } from "@rakazo/adapter-kit";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { listBillingCheckoutIds, rememberBillingCheckoutIds, runAsSystem } from "@rakazo/db";
import { decryptDeploymentCredentialSecret } from "../../models/deployment-model.js";
import { RazorpayBillingProvider } from "./razorpay/razorpay-billing.js";
import { StripeBillingProvider } from "./stripe/stripe-billing.js";

type BillingPrisma = Partial<
  Pick<
    PrismaClient,
    "deploymentCredential" | "deploymentSettings" | "billingAccount" | "billingPaymentRecord"
  >
>;

function razorpayCheckoutStore(prisma: BillingPrisma) {
  if (!prisma.billingAccount || !prisma.billingPaymentRecord) return undefined;
  const db = prisma as PrismaClient;
  return {
    list: (customerId: string) => listBillingCheckoutIds(db, customerId),
    remember: (customerId: string, ids: readonly string[]) =>
      rememberBillingCheckoutIds(db, customerId, ids),
  };
}

const UNCONFIGURED_DESCRIPTOR = {
  id: "unconfigured",
  contractVersion: "1",
  adapterVersion: "0.1.0",
  capabilities: { trials: false, portal: false, modelCredits: false },
};

const OPTIONAL_BILLING_METHODS = new Set<keyof BillingProvider>([
  "createCreditCheckout",
  "listCreditPurchases",
  "listPlanPayments",
  "refundInvoice",
  "listCustomerPayments",
  "refundPayment",
  "setMonthlyCredits",
  "createByokCheckout",
  "endTrial",
  "changeByokPlan",
  "endByokPlans",
  "resumeByokPlans",
  "grantBalanceCredit",
  "firstPaymentAt",
]);

function unconfiguredError(): ClientError {
  return new ClientError(
    "SERVICE_UNAVAILABLE",
    "Billing provider is not configured. Add Razorpay or Stripe credentials in Admin → Credentials.",
  );
}

/**
 * Resolves the active `BillingProvider` from encrypted `DeploymentCredential` rows
 * (`category: "billing"`) and `DeploymentSettings.billingProvider`, falling back to
 * environment-configured billing when no database credential is enabled.
 */
class ConfiguredBillingProvider implements BillingProvider {
  private active: BillingProvider | undefined;
  private cacheKey: string | undefined;
  private refreshing: Promise<BillingProvider | undefined> | undefined;

  constructor(
    private readonly prisma: BillingPrisma,
    private readonly secrets: Pick<SecretStore, "load">,
    private readonly options: {
      envFallback?: BillingProvider;
      preferredEnvProvider?: string;
    } = {},
  ) {
    this.active = options.envFallback;
  }

  /** Reloads active billing credentials from the database (idempotent & single-flight). */
  async refresh(): Promise<BillingProvider | undefined> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = this.loadActive().finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  isConfigured(): boolean {
    return this.active !== undefined;
  }

  private async loadActive(): Promise<BillingProvider | undefined> {
    if (!this.prisma.deploymentCredential) {
      this.active = this.options.envFallback;
      this.cacheKey = undefined;
      return this.active;
    }

    const [settings, rows] = await runAsSystem("read deployment billing provider", () =>
      Promise.all([
        this.prisma.deploymentSettings
          ? this.prisma.deploymentSettings.findUnique({
              where: { id: "default" },
              select: { billingProvider: true, billingCurrency: true },
            })
          : Promise.resolve(null),
        this.prisma.deploymentCredential!.findMany({
          where: { category: "billing", enabled: true },
          orderBy: [{ isDefault: "desc" }, { priority: "asc" }, { createdAt: "asc" }],
          select: { id: true, provider: true, ciphertext: true },
        }),
      ]),
    );

    const preferred =
      settings?.billingProvider?.trim().toLowerCase() ||
      this.options.preferredEnvProvider?.trim().toLowerCase() ||
      undefined;
    const currency = settings?.billingCurrency?.trim().toLowerCase() || "inr";

    const match =
      (preferred ? rows.find((row) => row.provider.toLowerCase() === preferred) : undefined) ??
      rows[0];

    if (!match) {
      const envId = this.options.envFallback?.describe().id.toLowerCase();
      if (!preferred || !envId || envId === preferred) {
        this.active = this.options.envFallback;
      } else {
        this.active = this.options.envFallback;
      }
      this.cacheKey = undefined;
      return this.active;
    }

    const nextKey = `${match.id}:${match.provider}:${match.ciphertext}:${currency}`;
    if (this.cacheKey === nextKey && this.active) return this.active;

    const secret = await decryptDeploymentCredentialSecret(
      this.secrets,
      match.id,
      match.ciphertext,
    );
    const providerId = match.provider.toLowerCase();
    if (providerId === "razorpay") {
      if (!secret.secondary || !secret.webhookSecret) {
        throw new Error("Razorpay credential requires Key ID, Key Secret, and Webhook Secret.");
      }
      const rawKey = secret.key.trim();
      const rawSecondary = secret.secondary.trim();
      // Admin UI puts Key Secret in secretValue and Key ID ("rzp_...") in secondarySecret;
      // accept either field order without breaking tests that pass Key ID as secretValue.
      const secondaryIsKeyId = rawSecondary.startsWith("rzp_") && !rawKey.startsWith("rzp_");
      this.active = new RazorpayBillingProvider({
        keyId: secondaryIsKeyId ? rawSecondary : rawKey,
        keySecret: secondaryIsKeyId ? rawKey : rawSecondary,
        webhookSecret: secret.webhookSecret.trim(),
        currency,
        checkouts: razorpayCheckoutStore(this.prisma),
      });
    } else if (providerId === "stripe") {
      if (!secret.webhookSecret) {
        throw new Error("Stripe credential requires Secret Key and Webhook Secret.");
      }
      this.active = new StripeBillingProvider({
        secretKey: secret.key,
        webhookSecret: secret.webhookSecret,
      });
    } else {
      this.active = this.options.envFallback;
    }
    this.cacheKey = nextKey;
    return this.active;
  }

  private async requireProvider(): Promise<BillingProvider> {
    const provider = this.active ?? (await this.refresh());
    if (!provider) throw unconfiguredError();
    return provider;
  }

  describe() {
    return this.active?.describe() ?? UNCONFIGURED_DESCRIPTOR;
  }

  async getPrice() {
    return (await this.requireProvider()).getPrice();
  }

  async createCustomer(input: { email: string; organizationId: string }) {
    return (await this.requireProvider()).createCustomer(input);
  }

  async createCheckout(input: Parameters<BillingProvider["createCheckout"]>[0]) {
    return (await this.requireProvider()).createCheckout(input);
  }

  async expireOpenCheckouts(customerId: string) {
    return (await this.requireProvider()).expireOpenCheckouts(customerId);
  }

  async expireCheckout(id: string) {
    return (await this.requireProvider()).expireCheckout(id);
  }

  async createPortal(input: Parameters<BillingProvider["createPortal"]>[0]) {
    return (await this.requireProvider()).createPortal(input);
  }

  async getCustomerSubscription(customerId: string) {
    return (await this.requireProvider()).getCustomerSubscription(customerId);
  }

  async updateSeats(customerId: string, seats: number) {
    return (await this.requireProvider()).updateSeats(customerId, seats);
  }

  async cancelCustomerSubscriptions(customerId: string) {
    return (await this.requireProvider()).cancelCustomerSubscriptions(customerId);
  }

  parseWebhook(rawBody: string, headers: Headers) {
    if (!this.active) return null;
    return this.active.parseWebhook(rawBody, headers);
  }

  async customerForPayment(paymentId: string) {
    if (!this.active) return null;
    return this.active.customerForPayment(paymentId);
  }

  /** Resolves an optional capability method only when the active provider implements it. */
  resolveOptional<K extends keyof BillingProvider>(method: K): BillingProvider[K] | undefined {
    const current = this.active;
    if (!current || typeof current[method] !== "function") return undefined;
    return (async (...args: unknown[]) => {
      const provider = await this.requireProvider();
      const fn = provider[method] as ((...a: unknown[]) => unknown) | undefined;
      if (typeof fn !== "function") {
        throw new ClientError(
          "NOT_FOUND",
          "Operation is not supported by the active billing provider.",
        );
      }
      return fn.apply(provider, args);
    }) as BillingProvider[K];
  }
}

const configuredTargets = new WeakMap<BillingProvider, ConfiguredBillingProvider>();

/**
 * Wraps a `ConfiguredBillingProvider` in a proxy so optional capability checks
 * (such as `provider.changeByokPlan` or `provider.refundPayment`) reflect whichever
 * provider is currently configured in the database or environment.
 */
export function createConfiguredBillingProvider(
  prisma: BillingPrisma,
  secrets: Pick<SecretStore, "load">,
  options: { envFallback?: BillingProvider; preferredEnvProvider?: string } = {},
): BillingProvider {
  const inner = new ConfiguredBillingProvider(prisma, secrets, options);
  const proxy = new Proxy(inner, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && OPTIONAL_BILLING_METHODS.has(prop as keyof BillingProvider)) {
        return target.resolveOptional(prop as keyof BillingProvider);
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  configuredTargets.set(proxy, inner);
  return proxy;
}

/** Refreshes dynamic billing credentials if `provider` is backed by `ConfiguredBillingProvider`. */
export async function refreshBillingProvider(
  provider: BillingProvider | undefined,
): Promise<boolean> {
  if (!provider) return false;
  const inner =
    provider instanceof ConfiguredBillingProvider ? provider : configuredTargets.get(provider);
  if (!inner) return false;
  await inner.refresh();
  return inner.isConfigured();
}
