import { useLingui } from "@lingui/react/macro";
import type { BillingCheckoutResult, BillingStatus } from "@rakazo/contracts";
import { followStream } from "@rakazo/core";
import { toast } from "@rakazo/ui-web";
import { useEffect, useEffectEvent, useState } from "react";
import type { RpcClient } from "../query/rpc";
import { useEventListener } from "../use-event-listener";

/** A payment landed since `before`: access started, credits grew, or a new paid payment is listed. */
function paymentLanded(before: BillingStatus, next: BillingStatus) {
  const latest = next.recentPayments?.[0];
  return (
    (next.access && !before.access) ||
    (next.balanceUsd ?? 0) > (before.balanceUsd ?? 0) + 0.0001 ||
    (latest?.status === "captured" && latest.id !== before.recentPayments?.[0]?.id)
  );
}

/**
 * A UPI QR shown on the page instead of the provider's payment window. It closes by itself once
 * paid: the server signals the organization when the provider reports the payment, and focus
 * re-checks in case that signal was missed while the payment happened in another app.
 */
export function useUpiQrCheckout({
  status,
  client,
  onPaid,
}: {
  status: BillingStatus;
  client: Pick<RpcClient, "billing" | "notifications">;
  onPaid: () => Promise<void> | void;
}) {
  const { t } = useLingui();
  const [session, setSession] = useState<{
    result: BillingCheckoutResult;
    before: BillingStatus;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  async function verify(silent = false) {
    if (!session) return;
    if (!silent) {
      setChecking(true);
      setNotice(null);
    }
    try {
      if (paymentLanded(session.before, await client.billing.refresh())) {
        setSession(null);
        toast.success(t`Payment received`);
        await onPaid();
      } else if (!silent) {
        setNotice(t`No payment yet. This closes by itself once your UPI app confirms it.`);
      }
    } catch {
      if (!silent) setNotice(t`Could not check payment status yet. Please try again.`);
    } finally {
      if (!silent) setChecking(false);
    }
  }

  const recheck = useEffectEvent(() => void verify(true));
  const open = session !== null;
  useEffect(() => {
    if (!open) return;
    return followStream(
      (signal) => client.notifications.subscribe(undefined, { signal }),
      (frame) => {
        if (frame.type === "organizations") recheck();
      },
    );
  }, [open, client]);
  const onVisible = () => {
    if (document.visibilityState === "visible") recheck();
  };
  useEventListener(open ? window : null, "focus", onVisible);
  useEventListener(open ? document : null, "visibilitychange", onVisible);

  return {
    notice,
    checking,
    qrImageUrl: session?.result.checkout?.qrImageUrl ?? null,
    qrPayload: session?.result.checkout?.upiQrPayload ?? null,
    begin: (result: BillingCheckoutResult) => {
      setNotice(null);
      setSession({ result, before: status });
    },
    cancel: () => {
      setSession(null);
      setNotice(null);
    },
    verify,
  };
}
