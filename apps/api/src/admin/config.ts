import { BILLING_PROVIDER_CATALOG } from "@rakazo/adapters";
import type { AdminConfig, AdminConfigUpdate } from "@rakazo/contracts";
import { signupsOpen } from "@rakazo/core";
import { deploymentModelChangesScope, recordSecurityEvent, runAsSystem } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { RouterDeps } from "../router.js";
import { syncBillingConfiguration } from "./credentials.js";

export async function getAdminConfig(
  deps: Pick<RouterDeps, "prisma" | "billing" | "env">,
): Promise<AdminConfig> {
  const row = await runAsSystem("read admin config", () =>
    deps.prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: {
        saasMode: true,
        freeTierEnabled: true,
        starterCreditCents: true,
        starterRefreshMonthly: true,
        billingProvider: true,
        billingCurrency: true,
        defaultModelProvider: true,
        defaultModelId: true,
      },
    }),
  );

  const activeProvider = row?.billingProvider ?? deps.billing?.providerId ?? null;
  return {
    saasMode: row?.saasMode === "hosted_only" ? "hosted_only" : "byok",
    freeTierEnabled: row?.freeTierEnabled === true,
    starterCreditCents: row?.starterCreditCents ?? 200,
    starterRefreshMonthly: row?.starterRefreshMonthly === true,
    billingProvider: activeProvider,
    billingCurrency: row?.billingCurrency ?? "inr",
    defaultModelProvider: row?.defaultModelProvider ?? null,
    defaultModelId: row?.defaultModelId ?? null,
    availableBillingProviders: BILLING_PROVIDER_CATALOG.map((entry) => ({
      id: entry.id,
      label: entry.label,
      active: entry.id === activeProvider,
    })),
    signupEnabled: signupsOpen(deps.env.signupsEnabled),
  };
}

export async function updateAdminConfig(
  deps: Pick<RouterDeps, "prisma" | "billing" | "billingProvider" | "events" | "env">,
  actor: { userId: string; spaceId: string },
  input: AdminConfigUpdate,
): Promise<AdminConfig> {
  await runAsSystem("update admin config", () =>
    deps.prisma.deploymentSettings.upsert({
      where: { id: "default" },
      create: {
        id: "default",
        ...(input.saasMode !== undefined ? { saasMode: input.saasMode } : {}),
        ...(input.freeTierEnabled !== undefined ? { freeTierEnabled: input.freeTierEnabled } : {}),
        ...(input.starterCreditCents !== undefined
          ? { starterCreditCents: input.starterCreditCents }
          : {}),
        ...(input.starterRefreshMonthly !== undefined
          ? { starterRefreshMonthly: input.starterRefreshMonthly }
          : {}),
        ...(input.billingProvider !== undefined ? { billingProvider: input.billingProvider } : {}),
        ...(input.billingCurrency !== undefined
          ? { billingCurrency: input.billingCurrency.toLowerCase() }
          : {}),
        ...(input.defaultModelProvider !== undefined
          ? { defaultModelProvider: input.defaultModelProvider }
          : {}),
        ...(input.defaultModelId !== undefined ? { defaultModelId: input.defaultModelId } : {}),
      },
      update: {
        ...(input.saasMode !== undefined ? { saasMode: input.saasMode } : {}),
        ...(input.freeTierEnabled !== undefined ? { freeTierEnabled: input.freeTierEnabled } : {}),
        ...(input.starterCreditCents !== undefined
          ? { starterCreditCents: input.starterCreditCents }
          : {}),
        ...(input.starterRefreshMonthly !== undefined
          ? { starterRefreshMonthly: input.starterRefreshMonthly }
          : {}),
        ...(input.billingProvider !== undefined ? { billingProvider: input.billingProvider } : {}),
        ...(input.billingCurrency !== undefined
          ? { billingCurrency: input.billingCurrency.toLowerCase() }
          : {}),
        ...(input.defaultModelProvider !== undefined
          ? { defaultModelProvider: input.defaultModelProvider }
          : {}),
        ...(input.defaultModelId !== undefined ? { defaultModelId: input.defaultModelId } : {}),
      },
    }),
  );

  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: { action: "admin.config.update", ...input },
  });
  void deps.events?.publishSpaceChange?.(deploymentModelChangesScope, "deploymentModel");
  if (input.billingProvider !== undefined || input.billingCurrency !== undefined) {
    await bestEffort("refresh admin billing provider", syncBillingConfiguration(deps));
  }
  return getAdminConfig(deps);
}
