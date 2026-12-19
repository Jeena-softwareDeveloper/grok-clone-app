import { useLingui } from "@lingui/react/macro";
import type { WorkspaceMode, WorkspaceModeState } from "@rakazo/contracts";
import { MIN_MULTI_WORKER_CREDITS_CENTS, validateMultiWorkerActivation } from "@rakazo/contracts";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text } from "react-native";
import { authHeaders, currentApiBase, fetchMobileJson } from "../../lib/api/api";
import { mobileTokens } from "../../lib/appearance/appearance";
import { useThemedStyles } from "../../lib/native/native";
import type { Organization } from "../../lib/spaces/organizations";
import { refreshOrganizations } from "../../lib/spaces/organizations";
import { SettingsGroup, SettingsInputRow, SettingsRow, SettingsSwitch } from "./settings-group";

function formatUsdCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

async function putWorkspaceMode(input: {
  organizationId: string;
  workspaceMode: WorkspaceMode;
  maxWorkers?: number;
  confirmed: boolean;
}): Promise<WorkspaceModeState> {
  const apiBase = currentApiBase();
  const headers = await authHeaders();
  const { response, body } = await fetchMobileJson<
    Partial<WorkspaceModeState> & { error?: string; code?: string }
  >(
    `${apiBase}/api/workspace/mode`,
    {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(input),
    },
    {},
    apiBase,
  );
  if (!response.ok) {
    throw new Error(body?.error || "Could not update workspace mode.");
  }
  return body as WorkspaceModeState;
}

/**
 * Native Organization Multi-Worker toggle with client+server entitlement, wallet, and concurrency
 * checks plus an explicit credit-burn confirmation alert before leaving Single Personal mode.
 */
export function OrganizationWorkspaceModeSection({
  organization,
  canManage,
}: {
  organization: Organization;
  canManage: boolean;
}) {
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);

  const workspaceMode = organization.workspaceMode ?? "single";
  const isMultiWorker = workspaceMode === "multi_worker";
  const multiWorkerEligible = organization.multiWorkerEligible ?? false;
  const planMaxWorkers = organization.planMaxWorkers ?? 1;
  const walletBalanceCents = organization.walletBalanceCents ?? 0;
  const minRequiredCreditsCents =
    organization.minRequiredCreditsCents ?? MIN_MULTI_WORKER_CREDITS_CENTS;

  const initialWorkers = String(
    isMultiWorker
      ? Math.max(2, organization.maxWorkers ?? 2)
      : Math.max(2, Math.min(2, planMaxWorkers || 2)),
  );
  const [workersDraft, setWorkersDraft] = useState(initialWorkers);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setWorkersDraft(initialWorkers);
  }, [initialWorkers]);

  async function saveMode(nextMode: WorkspaceMode, nextWorkers: number, confirmed: boolean) {
    setSaving(true);
    setError(null);
    try {
      await putWorkspaceMode({
        organizationId: organization.id,
        workspaceMode: nextMode,
        maxWorkers: nextWorkers,
        confirmed,
      });
      await refreshOrganizations();
    } catch (err) {
      setError(err instanceof Error ? err.message : t`Could not update workspace mode.`);
    } finally {
      setSaving(false);
    }
  }

  function validateDraft(): number | null {
    const parsedWorkers = Number(workersDraft.trim());
    const check = validateMultiWorkerActivation({
      multiWorkerEligible,
      planMaxWorkers,
      walletBalanceCents,
      minRequiredCreditsCents,
      maxWorkers: parsedWorkers,
    });
    if (!check.ok) {
      if (check.code === "INSUFFICIENT_CREDITS") {
        setError(
          t`Add at least ${formatUsdCents(minRequiredCreditsCents)} in wallet credits (current: ${formatUsdCents(walletBalanceCents)}) before enabling Multi-Worker.`,
        );
      } else {
        setError(check.error);
      }
      return null;
    }
    return parsedWorkers;
  }

  function handleToggle(next: boolean) {
    if (!canManage || saving) return;
    setError(null);
    if (!next) {
      void saveMode("single", 1, true);
      return;
    }
    const target = validateDraft();
    if (target === null) return;
    Alert.alert(
      t`Enable Multi-Worker mode?`,
      t`Multi-Worker provisions up to ${target} separate cloud worker sandboxes instead of 1 shared computer. Cloud compute and credit burn multiply with each concurrent worker.`,
      [
        { text: t`Cancel`, style: "cancel" },
        {
          text: t`Enable Multi-Worker`,
          onPress: () => void saveMode("multi_worker", target, true),
        },
      ],
    );
  }

  function handleApplyWorkers() {
    if (!canManage || saving || !isMultiWorker) return;
    setError(null);
    const target = validateDraft();
    if (target === null || target === organization.maxWorkers) return;
    void saveMode("multi_worker", target, true);
  }

  const footer = multiWorkerEligible
    ? t`Plan allows 2 to ${planMaxWorkers} workers. Minimum wallet: ${formatUsdCents(minRequiredCreditsCents)}.`
    : t`Requires an active Pro, Org, or Agency plan.`;

  return (
    <SettingsGroup
      accessibilityLabel={t`Workspace execution`}
      label={t`Workspace execution`}
      footer={footer}
    >
      <SettingsSwitch
        key="multi-worker"
        label={t`Multi-Worker`}
        detail={
          isMultiWorker
            ? t`Up to ${organization.maxWorkers ?? 2} concurrent cloud worker sandboxes enabled.`
            : t`Single Personal Agent mode (1 shared workspace cloud computer).`
        }
        value={isMultiWorker}
        disabled={!canManage || saving}
        onChange={handleToggle}
      />
      {canManage ? (
        <SettingsInputRow
          key="max-workers"
          accessibilityLabel={t`Max workers`}
          editable={!saving}
          keyboardType="number-pad"
          placeholder={t`Max workers`}
          value={workersDraft}
          onChangeText={(next) => {
            setWorkersDraft(next);
            setError(null);
          }}
        />
      ) : null}
      {canManage && isMultiWorker ? (
        <SettingsRow
          key="apply-workers"
          accessibilityRole="button"
          disabled={saving}
          dimmed={saving}
          title={t`Apply worker limit`}
          trailing={saving ? <ActivityIndicator /> : undefined}
          onPress={handleApplyWorkers}
        />
      ) : null}
      {error ? (
        <Text key="error" accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </SettingsGroup>
  );
}

function createStyles() {
  const tokens = mobileTokens();
  return StyleSheet.create({
    error: {
      color: tokens.destructive,
      fontSize: 13,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
  });
}
