import { Trans, useLingui } from "@lingui/react/macro";
import type { BillingStatus } from "@rakazo/contracts";
import { billingDateLabel } from "@rakazo/i18n/billing";
import { Button, toast } from "@rakazo/ui-web";
import { useState } from "react";
import { useSave } from "../../lib/query/query";
import { ConfirmDialog } from "../ConfirmDialog";

/**
 * When the plan renews or ends, and the owner's way to stop or keep it. Cancelling stops renewal;
 * access runs to the end of the paid period.
 */
export function SubscriptionControls({
  status,
  refresh,
  showDate = true,
}: {
  status: BillingStatus;
  refresh: () => Promise<void>;
  showDate?: boolean;
}) {
  const { t, i18n } = useLingui();
  const [open, setOpen] = useState(false);
  const change = useSave({
    save: async (work: "cancel" | "resume", client) => {
      if (work === "cancel") await client.billing.cancelSubscription();
      else await client.billing.resumeSubscription();
      await refresh();
    },
    onFailed: () => toast.error(t`Could not update billing`),
  });
  const date = showDate && status.access ? billingDateLabel(status, i18n.locale || "en") : null;
  if (!date && !(status.canManage && (status.canCancel || status.canResume))) return null;
  return (
    <div data-testid="subscription-controls" className="mt-4 flex flex-wrap items-center gap-3">
      {date ? <span className="text-body-sm text-muted-foreground">{date}</span> : null}
      {status.canManage && status.canResume ? (
        <Button variant="secondary" disabled={change.pending} onClick={() => change.run("resume")}>
          <Trans>Keep subscription</Trans>
        </Button>
      ) : null}
      {status.canManage && status.canCancel ? (
        <>
          <Button variant="ghost" disabled={change.pending} onClick={() => setOpen(true)}>
            <Trans>Cancel subscription</Trans>
          </Button>
          <ConfirmDialog
            open={open}
            onCancel={() => setOpen(false)}
            variant="destructive"
            title={<Trans>Cancel subscription?</Trans>}
            description={
              status.currentPeriodEndsAt ? (
                <Trans>
                  You keep access until the end of the paid period. Your plan will not renew.
                </Trans>
              ) : (
                <Trans>You keep access until the end of the paid period.</Trans>
              )
            }
            confirmDisabled={change.pending}
            onConfirm={() => {
              setOpen(false);
              change.run("cancel");
            }}
            confirmLabel={<Trans>Cancel subscription</Trans>}
          />
        </>
      ) : null}
    </div>
  );
}
