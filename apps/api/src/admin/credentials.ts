import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type { SecretCleanup } from "@rakazo/adapters";
import {
  adminCredentialProviderCatalog,
  cleanUpUnsavedSecret,
  decryptDeploymentCredentialSecret,
  finishSecretCleanup,
  recordSecretCleanup,
  refreshBillingProvider,
  refreshComputerProvider,
  savedSecretIn,
  verifyCatalogProviderApiKey,
  verifySandboxProviderApiKey,
} from "@rakazo/adapters";
import type {
  AdminCredentialSummary,
  AdminCredentialUpsert,
  AdminEnvCredentialStatus,
} from "@rakazo/contracts";
import { canonicalPiProviderId } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { DeploymentCredential } from "@rakazo/db";
import {
  deploymentModelChangesScope,
  recordSecurityEvent,
  runAsSystem,
  withTransactionRetry,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { RouterDeps } from "../router.js";

class InvalidProviderCredentialError extends ClientError {
  constructor(message: string) {
    super("BAD_REQUEST", message);
  }
}

function maskSecretHint(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length < 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

/** Categories whose runtime reads an enabled vault key first and falls back to the env key. */
const VAULT_FIRST_CATEGORIES: ReadonlySet<string> = new Set(["ai_model", "sandbox", "billing"]);

function activeKeySource(
  category: string,
  vaultConfigured: boolean,
  envConfigured: boolean,
): AdminEnvCredentialStatus["activeSource"] {
  if (vaultConfigured && VAULT_FIRST_CATEGORIES.has(category)) return "vault";
  return envConfigured ? "env" : "none";
}

/** A provider's own refusal keeps its kind (rejected key vs. provider down); others are bad input. */
function verificationFailure(err: unknown, fallback: string): ClientError {
  if (err instanceof ClientError) return err;
  return new InvalidProviderCredentialError(err instanceof Error ? err.message : fallback);
}

function credentialDto(row: DeploymentCredential): AdminCredentialSummary {
  const allowedModels = Array.isArray(row.allowedModels)
    ? row.allowedModels.filter((item): item is string => typeof item === "string")
    : [];
  return {
    id: row.id,
    category: row.category as AdminCredentialSummary["category"],
    provider: row.provider,
    label: row.label,
    keyHint: row.keyHint,
    enabled: row.enabled,
    isDefault: row.isDefault,
    allowedModels,
    priority: row.priority,
    lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
    lastError: row.lastError,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function credentialCleanup(recordId: string, ref: string): SecretCleanup {
  return { kind: "deployment_credential", recordId, ref };
}

export async function listAdminCredentials(deps: Pick<RouterDeps, "prisma">): Promise<{
  saved: AdminCredentialSummary[];
  providers: AdminEnvCredentialStatus[];
  defaultModelProvider: string | null;
  defaultModelId: string | null;
}> {
  const [savedRows, settings] = await runAsSystem("list deployment credentials", () =>
    Promise.all([
      deps.prisma.deploymentCredential.findMany({
        orderBy: [
          { category: "asc" },
          { isDefault: "desc" },
          { priority: "asc" },
          { createdAt: "asc" },
        ],
      }),
      "deploymentSettings" in deps.prisma && deps.prisma.deploymentSettings
        ? deps.prisma.deploymentSettings.findUnique({
            where: { id: "default" },
            select: { defaultModelProvider: true, defaultModelId: true },
          })
        : Promise.resolve(null),
    ]),
  );

  const catalog = adminCredentialProviderCatalog();
  const providers: AdminEnvCredentialStatus[] = catalog.map((item) => {
    const envConfigured =
      item.envKeys.length > 0 &&
      item.envKeys.every((envName) => Boolean(process.env[envName]?.trim()));
    const vaultConfigured = savedRows.some(
      (row) => row.category === item.category && row.provider === item.provider && row.enabled,
    );
    return {
      category: item.category,
      provider: item.provider,
      label: item.label,
      envConfigured,
      vaultConfigured,
      activeSource: activeKeySource(item.category, vaultConfigured, envConfigured),
      supportsTest: item.supportsTest,
      ...(item.availableModels ? { availableModels: [...item.availableModels] } : {}),
    };
  });

  return {
    saved: savedRows.map(credentialDto),
    providers,
    defaultModelProvider: settings?.defaultModelProvider ?? null,
    defaultModelId: settings?.defaultModelId ?? null,
  };
}

export async function syncBillingConfiguration(
  deps: Pick<RouterDeps, "prisma" | "billingProvider">,
): Promise<void> {
  if (!deps.billingProvider) return;
  await refreshBillingProvider(deps.billingProvider);
  const modelCreditsEnabled = deps.billingProvider.describe().capabilities.modelCredits === true;
  if ("deploymentSettings" in deps.prisma && deps.prisma.deploymentSettings) {
    await runAsSystem("sync billing modelCreditsEnabled", () =>
      deps.prisma.deploymentSettings.upsert({
        where: { id: "default" },
        create: { id: "default", modelCreditsEnabled },
        update: { modelCreditsEnabled },
      }),
    );
  }
}

export async function upsertAdminCredential(
  deps: Pick<
    RouterDeps,
    "prisma" | "secrets" | "jobs" | "events" | "modelConnectionFetch" | "billingProvider"
  > & {
    sandbox?: RouterDeps["sandbox"];
  },
  actor: { userId: string; spaceId: string },
  input: AdminCredentialUpsert,
  signal?: AbortSignal,
): Promise<AdminCredentialSummary> {
  const existing = input.id
    ? await runAsSystem("read existing deployment credential", () =>
        deps.prisma.deploymentCredential.findUnique({ where: { id: input.id } }),
      )
    : null;
  if (input.id && !existing) {
    throw new ORPCError("NOT_FOUND", { message: "Credential not found" });
  }

  const targetRecordId = existing?.id ?? randomUUID();
  let nextCipher = existing?.ciphertext;
  let nextHint = existing?.keyHint ?? null;
  let pendingSecretCleanup: SecretCleanup | undefined;

  if (input.secretValue) {
    if (input.category === "ai_model") {
      try {
        await verifyCatalogProviderApiKey(
          { provider: input.provider, apiKey: input.secretValue },
          deps.modelConnectionFetch,
          signal,
        );
      } catch (err) {
        throw verificationFailure(err, "Could not verify provider API key");
      }
    } else if (input.category === "sandbox") {
      try {
        await verifySandboxProviderApiKey(
          input.provider,
          input.secretValue,
          deps.modelConnectionFetch ?? fetch,
          signal,
        );
      } catch (err) {
        throw verificationFailure(err, "Could not verify sandbox API key");
      }
    } else if (input.category === "billing") {
      const normalizedProvider = input.provider.trim().toLowerCase();
      if (
        normalizedProvider === "razorpay" &&
        (!input.secondarySecret?.trim() || !input.webhookSecret?.trim())
      ) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Razorpay requires Key ID, Key Secret, and Webhook secret",
        });
      }
      if (normalizedProvider === "stripe" && !input.webhookSecret?.trim()) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Stripe requires Secret Key and Webhook secret",
        });
      }
    }
    const payload = JSON.stringify({
      kind: "api_key",
      key: input.secretValue.trim(),
      ...(input.secondarySecret?.trim() ? { secondary: input.secondarySecret.trim() } : {}),
      ...(input.webhookSecret?.trim() ? { webhookSecret: input.webhookSecret.trim() } : {}),
    });
    const sealed = await deps.secrets.put(
      payload,
      {
        operationId: "admin-credential",
        traceId: "admin-credential",
        spaceId: actor.spaceId,
        userId: actor.userId,
        signal: signal ?? new AbortController().signal,
      },
      { recordId: targetRecordId },
    );
    nextCipher = sealed.ciphertext;
    nextHint = maskSecretHint(input.secretValue);
    pendingSecretCleanup = {
      kind: "store_write",
      recordId: targetRecordId,
      ref: sealed.ciphertext,
    };
  } else if (!existing) {
    throw new ORPCError("BAD_REQUEST", { message: "Enter a credential key to save" });
  }

  const saved = await withTransactionRetry(() =>
    runAsSystem("save deployment credential", () =>
      deps.prisma.$transaction(async (tx) => {
        if (input.isDefault) {
          await tx.deploymentCredential.updateMany({
            where: {
              category: input.category,
              ...(existing ? { id: { not: existing.id } } : {}),
              isDefault: true,
            },
            data: { isDefault: false },
          });
        }
        const row = existing
          ? await tx.deploymentCredential.update({
              where: { id: existing.id },
              data: {
                category: input.category,
                provider: input.provider,
                label: input.label,
                ciphertext: nextCipher!,
                keyHint: nextHint,
                enabled: input.enabled,
                isDefault: input.isDefault,
                allowedModels: input.allowedModels,
                priority: input.priority,
                ...(input.secretValue ? { lastVerifiedAt: new Date(), lastError: null } : {}),
              },
            })
          : await tx.deploymentCredential.create({
              data: {
                id: targetRecordId,
                category: input.category,
                provider: input.provider,
                label: input.label,
                ciphertext: nextCipher!,
                keyHint: nextHint,
                enabled: input.enabled,
                isDefault: input.isDefault,
                allowedModels: input.allowedModels,
                priority: input.priority,
                lastVerifiedAt: input.secretValue ? new Date() : null,
              },
            });
        // Sync active deployment default model when an enabled AI key becomes the default.
        if (
          input.category === "ai_model" &&
          input.isDefault &&
          input.enabled &&
          "deploymentSettings" in tx &&
          tx.deploymentSettings
        ) {
          const catalogEntry = adminCredentialProviderCatalog().find(
            (item) =>
              item.category === "ai_model" &&
              canonicalPiProviderId(item.provider) === canonicalPiProviderId(input.provider),
          );
          const resolvedModelId =
            input.defaultModelId?.trim() ||
            input.allowedModels[0]?.trim() ||
            catalogEntry?.availableModels?.[0]?.id ||
            null;
          const canonicalProvider = canonicalPiProviderId(input.provider);
          if (resolvedModelId) {
            await tx.deploymentSettings.upsert({
              where: { id: "default" },
              create: {
                id: "default",
                defaultModelProvider: canonicalProvider,
                defaultModelId: resolvedModelId,
              },
              update: {
                defaultModelProvider: canonicalProvider,
                defaultModelId: resolvedModelId,
              },
            });
          }
        }
        if (input.secretValue && nextCipher) {
          await savedSecretIn(deps, tx, nextCipher);
          if (existing && existing.ciphertext !== nextCipher) {
            await recordSecretCleanup(
              deps,
              tx,
              credentialCleanup(existing.id, existing.ciphertext),
            );
          }
        }
        return row;
      }),
    ),
  ).catch(async (error) => {
    if (pendingSecretCleanup) await cleanUpUnsavedSecret(deps, pendingSecretCleanup);
    throw error;
  });

  if (existing && input.secretValue && existing.ciphertext !== nextCipher) {
    await finishSecretCleanup(deps, credentialCleanup(existing.id, existing.ciphertext));
  }

  await recordSecurityEvent({
    type: existing ? "credential.changed" : "credential.created",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: {
      action: "admin.credentials.upsert",
      category: saved.category,
      provider: saved.provider,
      credentialId: saved.id,
    },
  });
  void deps.events?.publishSpaceChange?.(deploymentModelChangesScope, "deploymentModel");
  if (saved.category === "sandbox" && deps.sandbox) {
    await bestEffort("refresh admin sandbox provider", refreshComputerProvider(deps.sandbox));
  }
  if (saved.category === "billing") {
    await bestEffort("refresh admin billing provider", syncBillingConfiguration(deps));
  }
  return credentialDto(saved);
}

export async function deleteAdminCredential(
  deps: Pick<RouterDeps, "prisma" | "secrets" | "jobs" | "events" | "billingProvider"> & {
    sandbox?: RouterDeps["sandbox"];
  },
  actor: { userId: string; spaceId: string },
  id: string,
): Promise<{ ok: true }> {
  const removed = await runAsSystem("delete deployment credential", () =>
    deps.prisma.$transaction(async (tx) => {
      const existing = await tx.deploymentCredential.findUnique({ where: { id } });
      if (!existing) throw new ORPCError("NOT_FOUND", { message: "Credential not found" });
      await tx.deploymentCredential.delete({ where: { id } });
      await recordSecretCleanup(deps, tx, credentialCleanup(existing.id, existing.ciphertext));
      return existing;
    }),
  );
  await finishSecretCleanup(deps, credentialCleanup(removed.id, removed.ciphertext));
  await recordSecurityEvent({
    type: "credential.deleted",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: {
      action: "admin.credentials.delete",
      category: removed.category,
      provider: removed.provider,
      credentialId: removed.id,
    },
  });
  void deps.events?.publishSpaceChange?.(deploymentModelChangesScope, "deploymentModel");
  if (removed.category === "sandbox" && deps.sandbox) {
    await bestEffort("refresh admin sandbox provider", refreshComputerProvider(deps.sandbox));
  }
  if (removed.category === "billing") {
    await bestEffort("refresh admin billing provider", syncBillingConfiguration(deps));
  }
  return { ok: true };
}

export async function testAdminCredential(
  deps: Pick<RouterDeps, "prisma" | "secrets" | "modelConnectionFetch">,
  id: string,
  signal?: AbortSignal,
): Promise<{ ok: boolean; message: string }> {
  const row = await runAsSystem("read deployment credential for test", () =>
    deps.prisma.deploymentCredential.findUnique({ where: { id } }),
  );
  if (!row) throw new ORPCError("NOT_FOUND", { message: "Credential not found" });

  try {
    const secret = await decryptDeploymentCredentialSecret(deps.secrets, row.id, row.ciphertext);
    if (row.category === "ai_model") {
      await verifyCatalogProviderApiKey(
        { provider: row.provider, apiKey: secret.key },
        deps.modelConnectionFetch,
        signal,
      );
    } else if (row.category === "sandbox") {
      await verifySandboxProviderApiKey(
        row.provider,
        secret.key,
        deps.modelConnectionFetch ?? fetch,
        signal,
      );
    }
    await runAsSystem("mark credential test succeeded", () =>
      deps.prisma.deploymentCredential.update({
        where: { id: row.id },
        data: { lastVerifiedAt: new Date(), lastError: null },
      }),
    );
    return { ok: true, message: "Verified successfully" };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Verification failed";
    await runAsSystem("mark credential test failed", () =>
      deps.prisma.deploymentCredential.update({
        where: { id: row.id },
        data: { lastError: message },
      }),
    );
    return { ok: false, message };
  }
}
