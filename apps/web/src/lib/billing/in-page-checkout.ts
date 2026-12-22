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

function checkoutWidgetOptions(checkout: BillingInPageCheckout) {
  const description = checkout.description ?? checkout.name;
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
    ...(checkout.email ? { prefill: { email: checkout.email } } : {}),
  };
}

/** Opens the provider checkout on this page. Resolves true after a successful payment. */
async function openInPageCheckout(checkout: BillingInPageCheckout): Promise<boolean> {
  const Razorpay = await loadCheckoutScript();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (paid: boolean) => {
      if (settled) return;
      settled = true;
      resolve(paid);
    };
    const widget = new Razorpay({
      ...checkoutWidgetOptions(checkout),
      handler: () => finish(true),
      modal: { ondismiss: () => finish(false) },
    });
    widget.open();
  });
}

/**
 * Pays on this page when the server sent checkout fields. Otherwise opens the hosted `url`.
 * Access still comes from the server refresh, not from the checkout callback alone.
 */
export async function openBillingCheckout(
  result: BillingCheckoutResult,
  afterPaid: () => Promise<void>,
): Promise<void> {
  if (!result.checkout) {
    window.location.assign(result.url);
    return;
  }
  if (await openInPageCheckout(result.checkout)) await afterPaid();
}
