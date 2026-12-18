import type {
  AdminCredentialSummary,
  AdminEnvCredentialStatus,
  CredentialCategory,
} from "@rakazo/contracts";

export interface CredDraft {
  id?: string;
  category: CredentialCategory;
  provider: string;
  label: string;
  secretValue: string;
  secondarySecret: string;
  webhookSecret: string;
  allowedModels: string[];
  customModelsText: string;
  defaultModelId: string;
  priority: string;
  enabled: boolean;
  isDefault: boolean;
}

export function emptyCredDraft(provider?: AdminEnvCredentialStatus): CredDraft {
  return {
    category: provider?.category ?? "ai_model",
    provider: provider?.provider ?? "",
    label: provider ? `${provider.label} Pool` : "",
    secretValue: "",
    secondarySecret: "",
    webhookSecret: "",
    allowedModels: [],
    customModelsText: "",
    defaultModelId: provider?.availableModels?.[0]?.id ?? "",
    priority: "100",
    enabled: true,
    isDefault: false,
  };
}

export function draftFromSaved(
  item: AdminCredentialSummary,
  providerInfo?: AdminEnvCredentialStatus,
  activeDefaultModelId?: string | null,
): CredDraft {
  const catalogIds = new Set((providerInfo?.availableModels ?? []).map((m) => m.id));
  const selectedCatalog = item.allowedModels.filter((id) => catalogIds.has(id));
  const customOnly = item.allowedModels.filter((id) => !catalogIds.has(id));
  const fallbackModel =
    (item.isDefault && activeDefaultModelId ? activeDefaultModelId : null) ??
    item.allowedModels[0] ??
    providerInfo?.availableModels?.[0]?.id ??
    "";
  return {
    id: item.id,
    category: item.category,
    provider: item.provider,
    label: item.label,
    secretValue: "",
    secondarySecret: "",
    webhookSecret: "",
    allowedModels: selectedCatalog,
    customModelsText: customOnly.join(", "),
    defaultModelId: fallbackModel,
    priority: String(item.priority),
    enabled: item.enabled,
    isDefault: item.isDefault,
  };
}

export function parseCustomModels(text: string): string[] {
  return text
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
}

/** The first thing the form still needs, so the dialog can say so before sending anything. */
export function missingDraftField(
  item: CredDraft,
): "provider" | "label" | "secret" | "billing" | null {
  if (!item.provider.trim()) return "provider";
  if (!item.label.trim()) return "label";
  if (item.id) return null;
  if (!item.secretValue.trim()) return "secret";
  if (
    item.category === "billing" &&
    (!item.webhookSecret.trim() || (item.provider === "razorpay" && !item.secondarySecret.trim()))
  ) {
    return "billing";
  }
  return null;
}
