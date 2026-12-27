// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import { openBillingCheckout, staysOnDesktopUpiQr } from "./in-page-checkout";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty("--primary");
  document.documentElement.style.removeProperty("--background");
  delete window.Razorpay;
});

it("opens checkout with the Jeenora Desk name, logo, and theme", async () => {
  document.documentElement.style.setProperty("--primary", "#2563eb");
  document.documentElement.style.setProperty("--background", "#0b1120");
  let options: Record<string, unknown> | undefined;
  window.Razorpay = class {
    constructor(next: Record<string, unknown>) {
      options = next;
    }
    open() {
      (options?.handler as () => void)?.();
    }
  } as never;

  await openBillingCheckout(
    {
      url: "https://rzp.io/i/sub_1",
      checkout: { keyId: "rzp_test_123", subscriptionId: "sub_1", name: "Pro" },
    },
    async () => undefined,
  );

  expect(options).toMatchObject({
    key: "rzp_test_123",
    subscription_id: "sub_1",
    name: "Jeenora Desk",
    description: "Pro",
    image: new URL("/icon-192.png", document.baseURI).href,
    theme: { color: "#2563eb", backdrop_color: "#0b1120" },
  });
});

it("filters Razorpay options to UPI only when requested", async () => {
  let options: Record<string, unknown> | undefined;
  window.Razorpay = class {
    constructor(next: Record<string, unknown>) {
      options = next;
    }
    open() {
      (options?.handler as () => void)?.();
    }
  } as never;

  await openBillingCheckout(
    {
      url: "https://rzp.io/i/sub_1",
      checkout: { keyId: "rzp_test_123", subscriptionId: "sub_1", name: "Pro" },
    },
    async () => undefined,
    { customerName: "Jeena", paymentMethod: "upi" },
  );

  expect(options).toMatchObject({
    prefill: { name: "Jeena", method: "upi" },
    readonly: { name: true },
    hidden: { contact: true },
    config: {
      display: {
        blocks: {
          upi_block: {
            name: "UPI",
            instruments: [{ method: "upi", flows: ["qr"] }],
          },
        },
        sequence: ["block.upi_block"],
        preferences: { show_default_blocks: false },
      },
    },
  });
});

it("keeps desktop UPI on our page and lets a phone open checkout", () => {
  expect(staysOnDesktopUpiQr("upi")).toBe(true);
  expect(staysOnDesktopUpiQr("card")).toBe(false);
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14)");
  expect(staysOnDesktopUpiQr("upi")).toBe(false);
});

it("hides the contact step and opens UPI apps on a phone", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14)");
  let options: Record<string, unknown> | undefined;
  window.Razorpay = class {
    constructor(next: Record<string, unknown>) {
      options = next;
    }
    open() {
      (options?.handler as () => void)?.();
    }
  } as never;

  await openBillingCheckout(
    {
      url: "https://rzp.io/i/order_1",
      checkout: {
        keyId: "rzp_test_123",
        orderId: "order_1",
        name: "Pro",
        email: "billing@example.test",
      },
    },
    async () => undefined,
    { customerName: "Jeena", paymentMethod: "upi" },
  );

  expect(options).toMatchObject({
    prefill: { email: "billing@example.test", name: "Jeena", method: "upi" },
    readonly: { email: true, name: true },
    hidden: { contact: true, email: true },
    config: {
      display: {
        blocks: {
          upi_block: { instruments: [{ method: "upi" }] },
        },
      },
    },
  });
});

it("refreshes billing after checkout closes on an already paid order", async () => {
  const afterPaid = vi.fn(async () => undefined);
  window.Razorpay = class {
    constructor(private readonly options: { modal: { ondismiss: () => void } }) {}
    open() {
      this.options.modal.ondismiss();
    }
  } as never;

  await openBillingCheckout(
    {
      url: "https://rzp.io/i/order_1",
      checkout: { keyId: "rzp_test_123", orderId: "order_1", name: "Pro" },
    },
    afterPaid,
  );

  expect(afterPaid).toHaveBeenCalledOnce();
});
