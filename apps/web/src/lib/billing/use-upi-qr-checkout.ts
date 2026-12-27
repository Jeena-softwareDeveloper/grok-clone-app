import { useLingui } from "@lingui/react/macro";
import type { BillingCheckoutResult, BillingStatus } from "@rakazo/contracts";
import { followStream } from "@rakazo/core";
import { toast } from "@rakazo/ui-web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RpcClient } from "../query/rpc";
import { useEventListener } from "../use-event-listener";

type QrSession = { result: BillingCheckoutResult; before: BillingStatus };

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
  const [session, setSession] = useState<QrSession | null>(null);
  // Checks overlap (a signal, focus, a click); only one may settle a session.
  const current = useRef<QrSession | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  function show(next: QrSession | null) {
    current.current = next;
    setSession(next);
    setNotice(null);
  }

  async function verify(silent = false) {
    const checked = current.current;
    if (!checked) return;
    if (!silent) {
      setChecking(true);
      setNotice(null);
    }
    try {
      const next = await client.billing.refresh();
      if (current.current !== checked) return;
      if (paymentLanded(checked.before, next)) {
        show(null);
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
    begin: (result: BillingCheckoutResult) => show({ result, before: status }),
    cancel: () => show(null),
    verify,
  };
}
