import type { CredentialCategory } from "@rakazo/contracts";
import { deploymentModelProviders } from "../../models/deployment-model.js";

interface BillingProviderCatalogEntry {
  id: string;
  label: string;
  currencies: readonly string[];
}

export const BILLING_PROVIDER_CATALOG: readonly BillingProviderCatalogEntry[] = [
  { id: "razorpay", label: "Razorpay (INR / UPI / Cards)", currencies: ["inr", "usd"] },
  { id: "stripe", label: "Stripe (Global Cards)", currencies: ["usd", "eur", "gbp", "inr"] },
];

/** Why a saved billing credential is incomplete, or null when the provider can use it. */
export function billingCredentialProblem(
  provider: string,
  input: { secondarySecret?: string | null; webhookSecret?: string | null },
): string | null {
  const id = provider.trim().toLowerCase();
  if (id === "razorpay" && (!input.secondarySecret?.trim() || !input.webhookSecret?.trim())) {
    return "Razorpay requires Key ID, Key Secret, and Webhook secret";
  }
  if (id === "stripe" && !input.webhookSecret?.trim()) {
    return "Stripe requires Secret Key and Webhook secret";
  }
  return null;
}

interface AdminCredentialProviderOption {
  category: CredentialCategory;
  provider: string;
  label: string;
  envKeys: readonly string[];
  supportsTest: boolean;
  availableModels?: readonly { id: string; label: string }[];
}

export function adminCredentialProviderCatalog(): AdminCredentialProviderOption[] {
  const aiModels: AdminCredentialProviderOption[] = deploymentModelProviders().map((entry) => ({
    category: "ai_model",
    provider: entry.id,
    label: entry.name,
    envKeys:
      entry.id === "google"
        ? ["GEMINI_API_KEY"]
        : entry.id === "openai"
          ? ["OPENAI_API_KEY"]
          : entry.id === "anthropic"
            ? ["ANTHROPIC_API_KEY"]
            : entry.id === "openrouter"
              ? ["OPENROUTER_API_KEY"]
              : entry.id === "xai"
                ? ["XAI_API_KEY"]
                : entry.id === "deepseek"
                  ? ["DEEPSEEK_API_KEY"]
                  : [],
    supportsTest: true,
    availableModels: entry.models,
  }));

  return [
    ...aiModels,
    {
      category: "billing",
      provider: "razorpay",
      label: "Razorpay",
      envKeys: ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"],
      supportsTest: false,
    },
    {
      category: "billing",
      provider: "stripe",
      label: "Stripe",
      envKeys: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
      supportsTest: false,
    },
    {
      category: "sandbox",
      provider: "e2b",
      label: "E2B Sandboxes",
      envKeys: ["E2B_API_KEY"],
      supportsTest: true,
    },
    {
      category: "sandbox",
      provider: "daytona",
      label: "Daytona Workspaces",
      envKeys: ["DAYTONA_API_KEY"],
      supportsTest: false,
    },
    {
      category: "email",
      provider: "smtp",
      label: "Transactional Email (SMTP / Resend)",
      envKeys: ["EMAIL_API_KEY", "SMTP_URL"],
      supportsTest: false,
    },
    {
      category: "media",
      provider: "media",
      label: "Media Generation",
      envKeys: ["MEDIA_GENERATION_API_KEY"],
      supportsTest: false,
    },
    {
      category: "voice",
      provider: "voice",
      label: "Live Voice Provider",
      envKeys: ["OPENAI_API_KEY", "GEMINI_API_KEY"],
      supportsTest: false,
    },
    {
      category: "search",
      provider: "web",
      label: "Web Search",
      envKeys: ["PARALLEL_API_KEY", "KEENABLE_API_KEY"],
      supportsTest: false,
    },
  ];
}
