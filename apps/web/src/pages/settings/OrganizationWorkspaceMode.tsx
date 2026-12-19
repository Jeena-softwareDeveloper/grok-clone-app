import { Trans, useLingui } from "@lingui/react/macro";
import type { WorkspaceMode, WorkspaceModeState } from "@rakazo/contracts";
import { MIN_MULTI_WORKER_CREDITS_CENTS, validateMultiWorkerActivation } from "@rakazo/contracts";
import { Button, Input, toast } from "@rakazo/ui-web";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Notice } from "../../components/Notice";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitchRow,
} from "../../components/settings/SettingsRows";
import { useQueryUserId } from "../../lib/query/query";
import { withSpaceHeaders } from "../../lib/query/rpc";
import type { Organization } from "../../lib/spaces/organizations";
import { organizationsQuery } from "../../lib/spaces/organizations";

function formatUsdCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

async function putWorkspaceMode(input: {
  organizationId: string;
  workspaceMode: WorkspaceMode;
  maxWorkers?: number;
  confirmed: boolean;
}): Promise<WorkspaceModeState> {
  const response = await fetch("/api/workspace/mode", {
    method: "PUT",
    credentials: "include",
    headers: withSpaceHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(input),
  });
  const payload = (await response.json().catch(() => null)) as
    | (Partial<WorkspaceModeState> & { error?: string; code?: string })
    | null;
  if (!response.ok) {
    throw new Error(payload?.error || "Could not update workspace mode.");
  }
  return payload as WorkspaceModeState;
}

/**
 * Organization Multi-Worker toggle with client+server entitlement, wallet, and concurrency checks
 * plus an explicit credit-burn confirmation modal before leaving Single Personal Agent mode.
 */
export function OrganizationWorkspaceModeSection({
  organization,
  canManage,
  onBusyChange,
}: {
  organization: Organization;
  canManage: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useLingui();
  const userId = useQueryUserId();
  const queryClient = useQueryClient();
  const workersId = useId();

  const workspaceMode = organization.workspaceMode ?? "single";
  const isMultiWorker = workspaceMode === "multi_worker";
  const multiWorkerEligible = organization.multiWorkerEligible ?? false;
  const planMaxWorkers = organization.planMaxWorkers ?? 1;
  const walletBalanceCents = organization.walletBalanceCents ?? 0;
  const minRequiredCreditsCents =
    organization.minRequiredCreditsCents ?? MIN_MULTI_WORKER_CREDITS_CENTS;

  const [workersDraft, setWorkersDraft] = useState(() =>
    String(
      isMultiWorker
        ? Math.max(2, organization.maxWorkers ?? 2)
        : Math.max(2, Math.min(2, planMaxWorkers || 2)),
    ),
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setWorkersDraft(
      String(
        isMultiWorker
          ? Math.max(2, organization.maxWorkers ?? 2)
          : Math.max(2, Math.min(2, planMaxWorkers || 2)),
      ),
    );
  }, [isMultiWorker, organization.maxWorkers, planMaxWorkers]);

  useEffect(() => {
    onBusyChange?.(saving);
  }, [saving, onBusyChange]);

  function applyStateToCache(next: WorkspaceModeState) {
    queryClient.setQueryData(
      organizationsQuery(userId).queryKey,
      (current: { activeOrganizationId: string; organizations: Organization[] } | undefined) => {
        if (!current) return current;
        return {
          ...current,
          organizations: current.organizations.map((item) =>
            item.id === organization.id
              ? {
                  ...item,
                  workspaceMode: next.workspaceMode,
                  maxWorkers: next.maxWorkers,
                  multiWorkerEligible: next.multiWorkerEligible,
                  planMaxWorkers: next.planMaxWorkers,
                  walletBalanceCents: next.walletBalanceCents,
                  minRequiredCreditsCents: next.minRequiredCreditsCents,
                }
              : item,
          ),
        };
      },
    );
    void queryClient.invalidateQueries({ queryKey: organizationsQuery(userId).queryKey });
  }

  async function saveMode(nextMode: WorkspaceMode, nextWorkers: number, confirmed: boolean) {
    setSaving(true);
    setError(null);
    try {
      const updated = await putWorkspaceMode({
        organizationId: organization.id,
        workspaceMode: nextMode,
        maxWorkers: nextWorkers,
        confirmed,
      });
      applyStateToCache(updated);
      setConfirmOpen(false);
      toast.success(t`Saved`);
    } catch (err) {
      const message = err instanceof Error ? err.message : t`Could not update workspace mode.`;
      setConfirmOpen(false);
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  function handleToggleChange(next: boolean) {
    if (!canManage || saving) return;
    setError(null);
    if (!next) {
      void saveMode("single", 1, true);
      return;
    }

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
      return;
    }
    setConfirmOpen(true);
  }

  function handleUpdateWorkers() {
    if (!canManage || saving || !isMultiWorker) return;
    setError(null);
    const parsedWorkers = Number(workersDraft.trim());
    const check = validateMultiWorkerActivation({
      multiWorkerEligible,
      planMaxWorkers,
      walletBalanceCents,
      minRequiredCreditsCents,
      maxWorkers: parsedWorkers,
    });
    if (!check.ok) {
      setError(check.error);
      return;
    }
    if (parsedWorkers === organization.maxWorkers) return;
    void saveMode("multi_worker", parsedWorkers, true);
  }

  const parsedTargetWorkers = Number(workersDraft.trim());

  return (
    <>
      <SettingsGroup
        title={<Trans>Workspace execution</Trans>}
        data-testid="organization-multi-worker"
      >
        <SettingsSwitchRow
          label={<Trans>Multi-Worker</Trans>}
          description={
            isMultiWorker ? (
              <Trans>
                Up to {organization.maxWorkers ?? 2} concurrent cloud worker sandboxes enabled.
              </Trans>
            ) : (
              <Trans>Single Personal Agent mode (1 shared workspace cloud computer).</Trans>
            )
          }
          checked={isMultiWorker}
          disabled={!canManage || saving}
          data-testid="multi-worker-toggle"
          onCheckedChange={handleToggleChange}
        >
          {error ? (
            <div className="mt-3">
              <Notice tone="error">{error}</Notice>
            </div>
          ) : null}
        </SettingsSwitchRow>

        {canManage ? (
          <SettingsRow
            label={<Trans>Max workers</Trans>}
            labelFor={workersId}
            description={
              multiWorkerEligible ? (
                <Trans>
                  Plan allows 2 to {planMaxWorkers} workers. Minimum wallet:{" "}
                  {formatUsdCents(minRequiredCreditsCents)}.
                </Trans>
              ) : (
                <Trans>Requires an active Pro, Org, or Agency plan.</Trans>
              )
            }
            control={
              <div className="flex items-center gap-2">
                <Input
                  id={workersId}
                  data-testid="max-workers-input"
                  type="number"
                  size="sm"
                  className="w-20"
                  min={2}
                  max={Math.max(2, planMaxWorkers)}
                  value={workersDraft}
                  disabled={saving}
                  onChange={(event) => {
                    setWorkersDraft(event.target.value);
                    setError(null);
                  }}
                />
                {isMultiWorker ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={saving}
                    onClick={handleUpdateWorkers}
                  >
                    <Trans>Apply</Trans>
                  </Button>
                ) : null}
              </div>
            }
          />
        ) : null}
      </SettingsGroup>

      {confirmOpen ? (
        <ConfirmDialog
          variant="default"
          busy={saving}
          onCancel={() => {
            if (!saving) setConfirmOpen(false);
          }}
          title={<Trans>Enable Multi-Worker mode?</Trans>}
          description={
            <Trans>
              Multi-Worker provisions up to{" "}
              {Number.isInteger(parsedTargetWorkers) ? parsedTargetWorkers : 2} separate cloud
              worker sandboxes instead of 1 shared computer. Cloud compute and credit burn multiply
              with each concurrent worker.
            </Trans>
          }
          confirmLabel={<Trans>Enable Multi-Worker</Trans>}
          onConfirm={() => {
            const target = Number.isInteger(parsedTargetWorkers) ? parsedTargetWorkers : 2;
            void saveMode("multi_worker", target, true);
          }}
        />
      ) : null}
    </>
  );
}
