import { getEnvApiKey } from "@earendil-works/pi-ai/compat";
import type { ModelUsageLookup, SecretStore } from "@rakazo/adapter-kit";
import { canonicalPiProviderId } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import { modelCreditOfferings } from "../model-credits/offerings.js";
import { LOCAL_PROVIDER_ID, localModelIds } from "../runtime/pi/models/pi-local-provider-id.js";
import type { PiCatalogEntry } from "../runtime/pi/models/pi-models.js";
import { hiddenCatalogModel, listPiCatalog } from "../runtime/pi/models/pi-models.js";
import { readModelCredential } from "./model-credential-read.js";

import { modelProviderDefinition, modelProviders } from "./model-provider-registry.js";
import { parseModelSecret } from "./model-secret.js";

export const DEFAULT_OPENROUTER_MODEL_ID = modelProviders.openrouter.deployment.defaultModel;

/**
 * What Pi reports for a provider that authenticates from the host instead of a key: an AWS
 * profile or task role for Amazon Bedrock, Application Default Credentials for Vertex.
 */
const HOST_CREDENTIALS = "<authenticated>";

/** The kind of host credentials a provider authenticates with, e.g. "AWS IAM". */
export function hostCredentialSource(provider: string): string {
  return modelProviderDefinition(provider)?.hostCredentials?.source ?? "host";
}

/**
 * The deployment-wide model default: which provider a run falls back to when no user
 * credential applies, and the key for that provider.
 *
 * Keyless host authentication requires explicit opt-in and a model id. Bedrock resolves
 * its credential chain (including instance roles) at request time; local models must be
 * declared by the operator; the Claude Code CLI uses the operator's own sign-in on this host;
 * other providers must report host credentials in the process environment. Host credentials
 * never become `key`.
 *
 * Vendor env names and model ids live in the model provider registry, not in core.
 */
export function resolveDeploymentModel(env: NodeJS.ProcessEnv = process.env) {
  const offerings = modelCreditOfferings(env);
  if (offerings) {
    const selected = offerings.offerings.find((entry) => entry.id === offerings.defaultOfferingId);
    return {
      provider: selected?.provider ?? "",
      model: selected?.modelId ?? "",
      key: undefined,
      configured: Boolean(selected),
      hostCredentials: false,
    };
  }
  const provider = env.PI_DEFAULT_PROVIDER?.trim() || "openrouter";
  // An unknown provider gets no key rather than another vendor's.
  const deployment = modelProviderDefinition(provider)?.deployment;
  const explicitModel = env.PI_DEFAULT_MODEL?.trim();
  const key = deployment ? env[deployment.keyEnv] : undefined;
  const hostCredentials =
    !key &&
    Boolean(explicitModel) &&
    env.PI_DEFAULT_CREDENTIALS?.trim() === "host" &&
    (provider === LOCAL_PROVIDER_ID
      ? localModelIds(env).includes(explicitModel!)
      : modelProviderDefinition(provider)?.hostCredentials?.resolvedAtRequest ||
        getEnvApiKey(provider) === HOST_CREDENTIALS);
  return {
    provider,
    model: explicitModel || deployment?.defaultModel || DEFAULT_OPENROUTER_MODEL_ID,
    key,
    configured: Boolean(key) || hostCredentials,
    hostCredentials,
  };
}

export function deploymentModelUsageLookup(): ModelUsageLookup | undefined {
  const model = resolveDeploymentModel();
  return model.key ? modelProviderDefinition(model.provider)?.usageLookup?.(model.key) : undefined;
}

/** Record id binding the key an admin saved for everyone to the deployment's settings row. */
export const DEPLOYMENT_MODEL_RECORD = "deployment-model";

/** The deployment settings row's fields that hold an admin's default model for everyone. */
export type SavedDeploymentModel = {
  defaultModelProvider?: string | null;
  defaultModelId?: string | null;
  deploymentModelProvider?: string | null;
  deploymentModelId?: string | null;
  deploymentModelCredentialCipher?: string | null;
  modelCreditsEnabled?: boolean;
  saasMode?: string | null;
};

/**
 * The model and key an admin connected for everyone, while they apply. In pure hosted SaaS mode
 * (`saasMode === "hosted_only"`), operator credentials remain usable alongside billing/credits.
 */
export function adminDeploymentModel(
  settings: SavedDeploymentModel | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): { provider: string; modelId: string; cipher: string } | null {
  const provider = settings?.deploymentModelProvider?.trim();
  const modelId = settings?.deploymentModelId?.trim();
  const cipher = settings?.deploymentModelCredentialCipher;
  if (!provider || !modelId || !cipher) return null;
  if (
    settings?.saasMode !== "hosted_only" &&
    (settings.modelCreditsEnabled || modelCreditOfferings(env))
  )
    return null;
  if (
    !listPiCatalog().some(
      (entry) =>
        entry.provider === provider && entry.id === modelId && eligibleDeploymentModel(entry),
    )
  )
    return null;
  return { provider, modelId, cipher };
}

export function matchingAdminDeploymentModel(
  settings: SavedDeploymentModel | null | undefined,
  provider: string,
  modelId: string,
) {
  const saved = adminDeploymentModel(settings);
  return saved &&
    canonicalPiProviderId(saved.provider) === canonicalPiProviderId(provider) &&
    saved.modelId === modelId
    ? saved
    : null;
}

export async function loadAdminDeploymentModelKey(
  secretStore: Pick<SecretStore, "load">,
  cipher: string,
): Promise<string> {
  const secret = parseModelSecret(
    await readModelCredential(secretStore, cipher, DEPLOYMENT_MODEL_RECORD, "deployment"),
  );
  if (secret.kind !== "api_key") throw new Error("Invalid deployment model credential");
  return secret.key;
}

/**
 * Providers an admin can connect for everyone with a key alone, and the models each runs. Ones
 * that need routing ids, a sign-in or an endpoint stay operator configuration.
 */
export function deploymentModelProviders(): {
  id: string;
  name: string;
  models: { id: string; label: string }[];
}[] {
  const providers = new Map<
    string,
    { id: string; name: string; models: { id: string; label: string }[] }
  >();
  for (const entry of listPiCatalog()) {
    if (!eligibleDeploymentModel(entry)) continue;
    const provider = providers.get(entry.provider) ?? {
      id: entry.provider,
      name: entry.providerName ?? entry.provider,
      models: [],
    };
    provider.models.push({ id: entry.id, label: entry.label });
    providers.set(entry.provider, provider);
  }
  return [...providers.values()];
}

function eligibleDeploymentModel(entry: PiCatalogEntry): boolean {
  return (
    !entry.placeholder &&
    !entry.endpointPresets &&
    !entry.routingFields?.length &&
    (entry.auth === "api-key" || entry.auth === "both") &&
    !modelProviderDefinition(entry.provider)?.requiresHostConfiguration &&
    !hiddenCatalogModel(entry)
  );
}

interface DecryptedOperatorCredential {
  id: string;
  provider: string;
  key: string;
  secondary?: string;
  webhookSecret?: string;
}

export async function decryptDeploymentCredentialSecret(
  secretStore: Pick<SecretStore, "load">,
  recordId: string,
  ciphertext: string,
): Promise<{ key: string; secondary?: string; webhookSecret?: string }> {
  const raw = await readModelCredential(secretStore, ciphertext, recordId, "deployment");
  try {
    const parsed = JSON.parse(raw) as {
      kind?: unknown;
      key?: unknown;
      secondary?: unknown;
      webhookSecret?: unknown;
    };
    if (typeof parsed.key === "string" && parsed.key) {
      return {
        key: parsed.key,
        ...(typeof parsed.secondary === "string" && parsed.secondary
          ? { secondary: parsed.secondary }
          : {}),
        ...(typeof parsed.webhookSecret === "string" && parsed.webhookSecret
          ? { webhookSecret: parsed.webhookSecret }
          : {}),
      };
    }
  } catch {
    // Fallback if plain API key string was sealed.
  }
  const modelSecret = parseModelSecret(raw);
  if (modelSecret.kind !== "api_key") throw new Error("Invalid deployment credential secret");
  return { key: modelSecret.key };
}

export async function loadPooledOperatorModelKey(
  prisma: Pick<PrismaClient, "deploymentCredential">,
  secretStore: Pick<SecretStore, "load">,
  provider: string,
): Promise<{ id: string; apiKey: string; redact: string[] } | null> {
  const target = canonicalPiProviderId(provider);
  const rows = await runAsSystem("read pooled deployment AI credential", () =>
    prisma.deploymentCredential.findMany({
      where: { category: "ai_model", enabled: true },
      orderBy: [{ isDefault: "desc" }, { priority: "asc" }, { createdAt: "asc" }],
      select: { id: true, provider: true, ciphertext: true },
    }),
  );
  const match = rows.find((row) => canonicalPiProviderId(row.provider) === target);
  if (!match) return null;
  const secret = await decryptDeploymentCredentialSecret(secretStore, match.id, match.ciphertext);
  return { id: match.id, apiKey: secret.key, redact: [secret.key] };
}

async function _loadPooledCredentialByCategory(
  prisma: Pick<PrismaClient, "deploymentCredential">,
  secretStore: Pick<SecretStore, "load">,
  category: string,
  provider?: string,
): Promise<DecryptedOperatorCredential | null> {
  const rows = await runAsSystem("read pooled deployment credential", () =>
    prisma.deploymentCredential.findMany({
      where: {
        category,
        enabled: true,
        ...(provider ? { provider } : {}),
      },
      orderBy: [{ isDefault: "desc" }, { priority: "asc" }, { createdAt: "asc" }],
      select: { id: true, provider: true, ciphertext: true },
    }),
  );
  const match = rows[0];
  if (!match) return null;
  const secret = await decryptDeploymentCredentialSecret(secretStore, match.id, match.ciphertext);
  return { id: match.id, provider: match.provider, ...secret };
}

export async function listHostedModels(
  prisma: Pick<PrismaClient, "deploymentCredential" | "deploymentSettings">,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Array<{ provider: string; modelId: string; label: string }>> {
  const [creds, settings] = await runAsSystem("list hosted deployment models", () =>
    Promise.all([
      prisma.deploymentCredential.findMany({
        where: { category: "ai_model", enabled: true },
        orderBy: [{ isDefault: "desc" }, { priority: "asc" }, { createdAt: "asc" }],
        select: { provider: true, allowedModels: true },
      }),
      prisma.deploymentSettings.findUnique({
        where: { id: "default" },
        select: {
          defaultModelProvider: true,
          defaultModelId: true,
          deploymentModelProvider: true,
          deploymentModelId: true,
        },
      }),
    ]),
  );

  const catalogProviders = deploymentModelProviders();
  const catalogByProvider = new Map(
    catalogProviders.map((entry) => [canonicalPiProviderId(entry.id), entry]),
  );
  const seen = new Set<string>();
  const models: Array<{ provider: string; modelId: string; label: string }> = [];

  const pushModel = (provider: string, modelId: string, label?: string) => {
    const canonical = canonicalPiProviderId(provider);
    const key = `${canonical}:${modelId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const cat = catalogByProvider.get(canonical);
    const matchedLabel = cat?.models.find((m) => m.id === modelId)?.label ?? label ?? modelId;
    models.push({ provider: canonical, modelId, label: matchedLabel });
  };

  if (settings?.defaultModelProvider && settings.defaultModelId) {
    pushModel(settings.defaultModelProvider, settings.defaultModelId);
  }
  if (settings?.deploymentModelProvider && settings.deploymentModelId) {
    pushModel(settings.deploymentModelProvider, settings.deploymentModelId);
  }

  for (const cred of creds) {
    const allowed = Array.isArray(cred.allowedModels)
      ? cred.allowedModels.filter(
          (item): item is string => typeof item === "string" && item.trim().length > 0,
        )
      : [];
    const cat = catalogByProvider.get(canonicalPiProviderId(cred.provider));
    if (allowed.length > 0) {
      for (const id of allowed) pushModel(cred.provider, id);
    } else if (cat) {
      for (const m of cat.models.slice(0, 6)) pushModel(cred.provider, m.id, m.label);
    }
  }

  // Fallback to configured env deployment model or any env provider key.
  const envDefault = resolveDeploymentModel(env);
  if (envDefault.configured && envDefault.provider && envDefault.model) {
    pushModel(envDefault.provider, envDefault.model);
  }
  for (const [providerId, def] of Object.entries(modelProviders)) {
    const keyEnv = "deployment" in def ? def.deployment?.keyEnv : undefined;
    const defModel = "deployment" in def ? def.deployment?.defaultModel : undefined;
    if (keyEnv && env[keyEnv]?.trim()) {
      const cat = catalogByProvider.get(canonicalPiProviderId(providerId));
      if (cat?.models[0]) {
        pushModel(providerId, defModel || cat.models[0].id);
      }
    }
  }

  return models;
}
