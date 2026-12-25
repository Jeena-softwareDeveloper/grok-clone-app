import { useLingui } from "@lingui/react/macro";
import type { BillingCheckoutResult, BillingStatus } from "@rakazo/contracts";
import { useEffect, useState } from "react";

/** A payment landed since `before`: access started, credits grew, or a new payment is listed. */
export function paymentLanded(before: BillingStatus, next: BillingStatus) {
  return (
    (next.access && !before.access) ||
    (next.balanceUsd ?? 0) > (before.balanceUsd ?? 0) + 0.0001 ||
    (next.recentPayments?.[0]?.id ?? null) !== (before.recentPayments?.[0]?.id ?? null)
  );
}

/**
 * A UPI QR shown on the page instead of the provider's payment window. Confirms on request and
 * whenever the tab regains focus, as the payment happens in another app.
 */
export function useUpiQrCheckout({
  status,
  readStatus,
  onPaid,
}: {
  status: BillingStatus;
  readStatus: () => Promise<BillingStatus>;
  onPaid: () => Promise<void> | void;
}) {
  const { t } = useLingui();
  const [session, setSession] = useState<{
    result: BillingCheckoutResult;
    customerName: string;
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
      if (paymentLanded(session.before, await readStatus())) {
        setSession(null);
        await onPaid();
      } else if (!silent) {
        setNotice(t`Waiting for UPI confirmation. If you just paid, tap verify again.`);
      }
    } catch {
      if (!silent) setNotice(t`Could not check payment status yet. Please try again.`);
    } finally {
      if (!silent) setChecking(false);
    }
  }

  useEffect(() => {
    if (!session) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") void verify(true);
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  });

  return {
    session,
    notice,
    checking,
    qrImageUrl: session?.result.checkout?.qrImageUrl ?? null,
    begin: (result: BillingCheckoutResult, customerName: string) => {
      setNotice(null);
      setSession({ result, customerName, before: status });
    },
    cancel: () => {
      setSession(null);
      setNotice(null);
    },
    verify,
  };
}
