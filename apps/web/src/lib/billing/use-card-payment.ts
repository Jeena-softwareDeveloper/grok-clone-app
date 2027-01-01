import { useLingui } from "@lingui/react/macro";
import type { BillingCheckoutResult, BillingInPageCheckout } from "@rakazo/contracts";
import { useRef, useState } from "react";
import type { CardDetails } from "./card-details";
import { checkoutLogoUrl, loadRazorpayScript } from "./in-page-checkout";

const CUSTOM_CHECKOUT_SCRIPT = "https://checkout.razorpay.com/v1/razorpay.js";
const CARD_FLOWS_WAIT_MS = 5000;

/** The provider's custom checkout: our page collects the card, its script submits it. */
type CustomCheckout = {
  createPayment: (data: Record<string, unknown>, options?: { nativeotp?: boolean }) => void;
  on: (event: string, handler: (payload?: unknown) => void) => void;
  emit: (event: string) => void;
  getCardFlows: (iin: string, callback: (flows: { otp?: boolean }) => void) => void;
  submitOTP: (otp: string) => void;
  resendOTP: () => void;
};

/** The custom card form cannot run; the caller should open Razorpay's standard checkout. */
export class CardCheckoutUnavailableError extends Error {
  constructor() {
    super("Card checkout is unavailable");
    this.name = "CardCheckoutUnavailableError";
  }
}

type CustomCheckoutConstructor = new (options: Record<string, unknown>) => CustomCheckout;

/** What the bank asks for before it approves the card: a code typed here, or its own page. */
export type CardVerification =
  | { kind: "otp"; retry: boolean; submitting: boolean }
  | { kind: "bank" };

function paymentData(checkout: BillingInPageCheckout, card: CardDetails) {
  return {
    ...(checkout.amountMinor ? { amount: checkout.amountMinor } : {}),
    ...(checkout.currency ? { currency: checkout.currency } : {}),
    ...(checkout.email ? { email: checkout.email } : {}),
    contact: card.contact,
    ...(checkout.orderId ? { order_id: checkout.orderId } : {}),
    // A subscription charges the card again, so the provider keeps it as a token.
    ...(checkout.subscriptionId
      ? { subscription_id: checkout.subscriptionId, save: 1, consent_to_save_card: 1 }
      : {}),
    method: "card",
    "card[number]": card.number,
    "card[name]": card.name,
    "card[expiry_month]": card.expiryMonth,
    "card[expiry_year]": card.expiryYear,
    "card[cvv]": card.cvv,
  };
}

function nativeOtpOffered(checkout: CustomCheckout, card: CardDetails): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), CARD_FLOWS_WAIT_MS);
    checkout.getCardFlows(card.number.slice(0, 6), (flows) => {
      clearTimeout(timer);
      resolve(flows.otp === true);
    });
  });
}

function errorDescription(payload: unknown): string | null {
  const error = (payload as { error?: { description?: unknown } } | undefined)?.error;
  return typeof error?.description === "string" && error.description ? error.description : null;
}

/**
 * Pays a card on this page through the provider's custom checkout. The bank's code is typed on
 * this page when the provider offers it for the card; otherwise the bank's own page opens in a
 * window, from a click so the browser does not block it.
 */
export function useCardPayment() {
  const { t } = useLingui();
  const [verification, setVerification] = useState<CardVerification | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const active = useRef<{
    checkout: CustomCheckout | null;
    atBank: () => void;
    cancel: () => void;
  } | null>(null);

  /** Resolves true once the provider reports the card paid; access still comes from a refresh. */
  async function pay(result: BillingCheckoutResult, card: CardDetails): Promise<boolean> {
    if (!result.checkout) {
      window.location.assign(result.url);
      return false;
    }
    const checkout = result.checkout;
    setError(null);
    setPaying(true);
    let Checkout: CustomCheckoutConstructor;
    try {
      Checkout = (await loadRazorpayScript(CUSTOM_CHECKOUT_SCRIPT)) as CustomCheckoutConstructor;
    } catch {
      setPaying(false);
      throw new CardCheckoutUnavailableError();
    }
    const data = paymentData(checkout, card);
    const options = { key: checkout.keyId, image: checkoutLogoUrl() };
    const declined = t`The payment did not go through. Check the card details or try another card.`;
    return new Promise<boolean>((resolve, reject) => {
      let settled = false;
      const finish = (paid: boolean, message: string | null = null) => {
        if (settled) return;
        settled = true;
        active.current = null;
        setVerification(null);
        setPaying(false);
        setError(paid ? null : message);
        resolve(paid);
      };
      const attempt = (instance: CustomCheckout, nativeOtp: boolean) => {
        let leftForBank = false;
        let cancelled = false;
        active.current = {
          checkout: instance,
          atBank: () => undefined,
          cancel: () => {
            cancelled = true;
            instance.emit("payment.cancel");
          },
        };
        instance.on("payment.success", () => finish(true));
        instance.on("payment.error", (payload) => {
          if (leftForBank) return;
          finish(false, cancelled ? null : (errorDescription(payload) ?? declined));
        });
        instance.on("payment.otp.required", (reason) =>
          setVerification({
            kind: "otp",
            retry: reason === "incorrect_otp_retry",
            submitting: false,
          }),
        );
        // The bank wants its own page after all: drop this attempt and open it from a click.
        instance.on("payment.3ds.required", () => {
          leftForBank = true;
          instance.emit("payment.cancel");
          askForBank();
        });
        try {
          instance.createPayment(data, nativeOtp ? { nativeotp: true } : {});
        } catch {
          finish(false, declined);
        }
      };
      const askForBank = () => {
        active.current = {
          checkout: null,
          atBank: () => {
            setVerification(null);
            attempt(new Checkout(options), false);
          },
          cancel: () => finish(false),
        };
        setVerification({ kind: "bank" });
      };
      let first: CustomCheckout;
      try {
        first = new Checkout(options);
      } catch {
        setPaying(false);
        reject(new CardCheckoutUnavailableError());
        return;
      }
      if (typeof first.createPayment !== "function" || typeof first.getCardFlows !== "function") {
        setPaying(false);
        reject(new CardCheckoutUnavailableError());
        return;
      }
      void nativeOtpOffered(first, card).then((nativeOtp) => {
        // The bank's window may open only while the Subscribe click still counts as recent.
        if (nativeOtp || navigator.userActivation?.isActive !== false) attempt(first, nativeOtp);
        else askForBank();
      });
    });
  }

  return {
    pay,
    busy: paying,
    error,
    verification,
    submitOtp(otp: string) {
      const checkout = active.current?.checkout;
      if (!checkout || verification?.kind !== "otp") return;
      setVerification({ ...verification, submitting: true });
      checkout.submitOTP(otp);
    },
    resendOtp() {
      active.current?.checkout?.resendOTP();
    },
    continueAtBank() {
      active.current?.atBank();
    },
    cancel() {
      active.current?.cancel();
    },
  };
}
