import type { BillingCheckoutResult, BillingStatus } from "@rakazo/contracts";
import { useRef, useState } from "react";
import { RazorpayCheckoutModal } from "../../components/billing/razorpay-checkout-modal";
import type { SaveSend } from "../query/query";
import { openBillingPage } from "./billing";

/** Opens checkout on this screen when the server sent popup fields; otherwise the hosted page. */
export function useInPageCheckout() {
  const [checkout, setCheckout] = useState<BillingCheckoutResult["checkout"] | null>(null);
  const done = useRef<((paid: boolean) => void) | null>(null);

  const modal = checkout ? (
    <RazorpayCheckoutModal
      checkout={checkout}
      onDone={(paid) => {
        setCheckout(null);
        done.current?.(paid);
        done.current = null;
      }}
    />
  ) : null;

  async function open(result: BillingCheckoutResult, send: SaveSend): Promise<BillingStatus> {
    if (result.checkout) {
      await new Promise<boolean>((resolve) => {
        done.current = resolve;
        setCheckout(result.checkout ?? null);
      });
      return send("billing/refresh", undefined);
    }
    return openBillingPage(result.url, send);
  }

  return { open, modal };
}
