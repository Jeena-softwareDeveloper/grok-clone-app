import type { BillingCheckoutResult, BillingInPageCheckout } from "@rakazo/contracts";

const CHECKOUT_SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
const CHECKOUT_BRAND = "Jeenora Desk";
const CHECKOUT_LOGO = "/icon-192.png";

type RazorpayCheckout = {
  open: () => void;
};

type RazorpayGlobal = new (options: Record<string, unknown>) => unknown;

declare global {
  interface Window {
    Razorpay?: RazorpayGlobal;
  }
}

const loadedFrom = new WeakMap<RazorpayGlobal, string>();
const loads = new Map<string, Promise<RazorpayGlobal>>();

/**
 * Loads one of the provider's scripts. Both name their constructor `window.Razorpay`, so each
 * keeps the one it defined and puts it back before use.
 */
export async function loadRazorpayScript(src: string): Promise<RazorpayGlobal> {
  const current = window.Razorpay;
  if (current && (loadedFrom.get(current) ?? src) === src) return current;
  let load = loads.get(src);
  if (!load) {
    load = new Promise<RazorpayGlobal>((resolve, reject) => {
      const script = document.createElement("script");
      const fail = () => {
        loads.delete(src);
        script.remove();
        reject(new Error("Checkout did not load"));
      };
      script.addEventListener(
        "load",
        () => {
          const loaded = window.Razorpay;
          if (!loaded) return fail();
          loadedFrom.set(loaded, src);
          resolve(loaded);
        },
        { once: true },
      );
      script.addEventListener("error", fail, { once: true });
      script.src = src;
      script.async = true;
      document.head.append(script);
    });
    loads.set(src, load);
  }
  const loaded = await load;
  window.Razorpay = loaded;
  return loaded;
}

export function checkoutLogoUrl(): string {
  return new URL(CHECKOUT_LOGO, document.baseURI).href;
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

export type CheckoutPaymentPreference = "upi" | "card";

export type BillingCheckoutOverrides = {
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
  return undefined;
}

function checkoutWidgetOptions(
  checkout: BillingInPageCheckout,
  overrides?: BillingCheckoutOverrides,
) {
  const description = checkout.description ?? checkout.name;
  const prefillMethod = overrides?.paymentMethod;
  const prefill = {
    ...(checkout.email ? { email: checkout.email } : {}),
    ...(prefillMethod ? { method: prefillMethod } : {}),
  };
  const config = checkoutDisplayConfig(prefillMethod);
  // The method was already chosen on our page. The account email is enough; do not ask for a mobile number.
  const hideContact = Boolean(prefillMethod);
  const readonly = checkout.email ? { email: true } : {};
  return {
    key: checkout.keyId,
    ...(checkout.subscriptionId ? { subscription_id: checkout.subscriptionId } : {}),
    ...(checkout.orderId ? { order_id: checkout.orderId } : {}),
    ...(checkout.amountMinor ? { amount: checkout.amountMinor } : {}),
    ...(checkout.currency ? { currency: checkout.currency } : {}),
    name: CHECKOUT_BRAND,
    ...(description ? { description } : {}),
    image: checkoutLogoUrl(),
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
  const Razorpay = (await loadRazorpayScript(CHECKOUT_SCRIPT)) as new (
    options: Record<string, unknown>,
  ) => RazorpayCheckout;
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
): Promise<boolean> {
  if (!result.checkout) {
    window.location.assign(result.url);
    return false;
  }
  const paid = await openInPageCheckout(result.checkout, overrides);
  await afterPaid();
  return paid;
}
