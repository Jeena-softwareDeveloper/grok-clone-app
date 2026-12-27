import type { BillingCheckoutResult, BillingInPageCheckout } from "@rakazo/contracts";

const CHECKOUT_SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
const CHECKOUT_BRAND = "Jeenora Desk";
const CHECKOUT_LOGO = "/icon-192.png";

type RazorpayCheckout = {
  open: () => void;
};

type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayCheckout;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

function loadCheckoutScript(): Promise<RazorpayConstructor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SCRIPT}"]`);
    if (existing?.dataset.failed === "1") existing.remove();
    const script =
      existing?.dataset.failed === "1" || !existing ? document.createElement("script") : existing;
    const done = () => {
      if (window.Razorpay) resolve(window.Razorpay);
      else reject(new Error("Checkout did not load"));
    };
    script.addEventListener("load", done, { once: true });
    script.addEventListener(
      "error",
      () => {
        script.dataset.failed = "1";
        reject(new Error("Checkout did not load"));
      },
      { once: true },
    );
    if (!script.isConnected) {
      script.src = CHECKOUT_SCRIPT;
      script.async = true;
      document.head.append(script);
    }
  });
}

function checkoutTheme() {
  const styles = getComputedStyle(document.documentElement);
  const color = styles.getPropertyValue("--primary").trim();
  const backdrop = styles.getPropertyValue("--background").trim();
  return {
    ...(color ? { color } : {}),
    ...(backdrop ? { backdrop_color: backdrop } : {}),
  };
}

export type CheckoutPaymentPreference = "upi" | "card" | "all";

export type BillingCheckoutOverrides = {
  customerName?: string;
  paymentMethod?: CheckoutPaymentPreference;
};

/** Phones pay UPI in an installed app. A QR on the same screen cannot be scanned. */
export function checkoutUsesUpiApps(): boolean {
  return typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/** Desktop UPI shows the QR on our page. A phone opens checkout so the UPI apps can be chosen. */
export function shouldShowUpiQr(
  paymentMethod: CheckoutPaymentPreference | undefined,
  qrImageUrl: string | undefined,
): boolean {
  return staysOnDesktopUpiQr(paymentMethod) && Boolean(qrImageUrl);
}

/** Desktop already chose UPI, so checkout stays on our page until the QR is paid. */
export function staysOnDesktopUpiQr(paymentMethod: CheckoutPaymentPreference | undefined): boolean {
  return paymentMethod === "upi" && !checkoutUsesUpiApps();
}

function checkoutDisplayConfig(method: CheckoutPaymentPreference | undefined) {
  if (method === "upi") {
    return {
      display: {
        blocks: {
          upi_block: {
            name: "UPI",
            instruments: [
              checkoutUsesUpiApps() ? { method: "upi" } : { method: "upi", flows: ["qr"] },
            ],
          },
        },
        hide: [
          { method: "card" },
          { method: "netbanking" },
          { method: "wallet" },
          { method: "emi" },
          { method: "paylater" },
        ],
        sequence: ["block.upi_block"],
        preferences: { show_default_blocks: false },
      },
    };
  }
  if (method === "card") {
    return {
      display: {
        blocks: {
          card_block: {
            name: "Card & Netbanking",
            instruments: [{ method: "card" }, { method: "netbanking" }],
          },
        },
        hide: [{ method: "upi" }, { method: "wallet" }, { method: "emi" }, { method: "paylater" }],
        sequence: ["block.card_block"],
        preferences: { show_default_blocks: false },
      },
    };
  }
  return undefined;
}

function checkoutWidgetOptions(
  checkout: BillingInPageCheckout,
  overrides?: BillingCheckoutOverrides,
) {
  const description = checkout.description ?? checkout.name;
  const prefillMethod =
    overrides?.paymentMethod === "upi" || overrides?.paymentMethod === "card"
      ? overrides.paymentMethod
      : undefined;
  const prefill = {
    ...(checkout.email ? { email: checkout.email } : {}),
    ...(overrides?.customerName ? { name: overrides.customerName } : {}),
    ...(prefillMethod ? { method: prefillMethod } : {}),
  };
  const config = checkoutDisplayConfig(overrides?.paymentMethod);
  // UPI was already chosen on our page. The account email is enough; do not ask for a mobile number.
  const hideContact = overrides?.paymentMethod === "upi";
  const readonly = {
    ...(checkout.email ? { email: true } : {}),
    ...(overrides?.customerName ? { name: true } : {}),
  };
  return {
    key: checkout.keyId,
    ...(checkout.subscriptionId ? { subscription_id: checkout.subscriptionId } : {}),
    ...(checkout.orderId ? { order_id: checkout.orderId } : {}),
    ...(checkout.amountMinor ? { amount: checkout.amountMinor } : {}),
    ...(checkout.currency ? { currency: checkout.currency } : {}),
    name: CHECKOUT_BRAND,
    ...(description ? { description } : {}),
    image: new URL(CHECKOUT_LOGO, document.baseURI).href,
    theme: checkoutTheme(),
    ...(Object.keys(prefill).length > 0 ? { prefill } : {}),
    ...(Object.keys(readonly).length > 0 ? { readonly } : {}),
    ...(hideContact
      ? { hidden: { contact: true, ...(checkout.email ? { email: true } : {}) } }
      : {}),
    ...(config ? { config } : {}),
  };
}

/** Opens the provider checkout on this page. Resolves true after a successful payment. */
async function openInPageCheckout(
  checkout: BillingInPageCheckout,
  overrides?: BillingCheckoutOverrides,
): Promise<boolean> {
  const Razorpay = await loadCheckoutScript();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (paid: boolean) => {
      if (settled) return;
      settled = true;
      resolve(paid);
    };
    const widget = new Razorpay({
      ...checkoutWidgetOptions(checkout, overrides),
      handler: () => finish(true),
      modal: { ondismiss: () => finish(false) },
    });
    widget.open();
  });
}

/**
 * Pays on this page when the server sent checkout fields. Otherwise opens the hosted `url`.
 * Access still comes from the server refresh, not from the checkout callback alone.
 * Refresh even after the popup closes: Razorpay can capture the order while checkout reports failure.
 */
export async function openBillingCheckout(
  result: BillingCheckoutResult,
  afterPaid: () => Promise<void>,
  overrides?: BillingCheckoutOverrides,
): Promise<void> {
  if (!result.checkout) {
    window.location.assign(result.url);
    return;
  }
  await openInPageCheckout(result.checkout, overrides);
  await afterPaid();
}
