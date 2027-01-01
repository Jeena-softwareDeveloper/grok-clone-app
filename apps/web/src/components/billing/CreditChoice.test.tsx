// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { BillingStatus } from "@rakazo/contracts";
import { deferred, flush } from "@rakazo/core/test-async";
import { toast } from "@rakazo/ui-web";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const billing = vi.hoisted(() => ({
  checkout: vi.fn(),
  portal: vi.fn(),
  selectFunding: vi.fn(),
  purchaseCredits: vi.fn(),
  plans: vi.fn(),
  startPlanCheckout: vi.fn(),
  refresh: vi.fn(),
}));
const me = vi.hoisted(() => vi.fn());
const accountMenuDisabled: Array<boolean> = vi.hoisted(() => []);

vi.mock("../legal/LegalLinks", () => ({
  useLegalLinks: () => ({
    privacy: "https://example.test/privacy",
    terms: "https://example.test/terms",
    refunds: "https://example.test/refunds",
  }),
  LegalLinks: () => null,
}));

vi.mock("../../lib/query/rpc", () => ({
  rpc: { billing, me },
  rpcForSpace: () => ({ billing }),
  createSpaceRpc: () => ({ billing }),
  selectedSpaceId: () => null,
  clearSpaceSelection: () => undefined,
}));
vi.mock("../account/AccountMenu", () => ({
  AccountMenu: ({ disabled }: { disabled?: boolean }) => {
    accountMenuDisabled.push(Boolean(disabled));
    return <div data-testid="account-menu" />;
  },
}));
vi.mock("@rakazo/ui-web", () => {
  const Button = ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  );
  const Container = ({ children, ...props }: ComponentProps<"div">) => (
    <div {...props}>{children}</div>
  );
  return {
    toast: { error: vi.fn(), success: vi.fn() },
    cn: (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" "),
    SectionHeading: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
    Button,
    Field: Container,
    FieldGroup: Container,
    FieldLabel: Container,
    FieldLegend: ({ children }: { children?: ReactNode }) => <legend>{children}</legend>,
    FieldSet: ({ children, ...props }: ComponentProps<"fieldset">) => (
      <fieldset {...props}>{children}</fieldset>
    ),
    FieldError: ({ children }: { children?: ReactNode }) => <div role="alert">{children}</div>,
    Input: (props: ComponentProps<"input">) => <input {...props} />,
    InputGroup: Container,
    InputGroupAddon: ({ align: _align, ...props }: ComponentProps<"div"> & { align?: string }) => (
      <div {...props} />
    ),
    InputGroupInput: (props: ComponentProps<"input">) => <input {...props} />,
    Spinner: () => null,
    Checkbox: ({
      onCheckedChange,
      ...props
    }: ComponentProps<"input"> & { onCheckedChange?: (checked: boolean) => void }) => (
      <input
        type="checkbox"
        onChange={(event) => onCheckedChange?.(event.target.checked)}
        {...props}
      />
    ),
    OptionSelect: ({
      id,
      value,
      onValueChange,
      options,
    }: {
      id?: string;
      value: string | null;
      onValueChange: (value: string) => void;
      options: { value: string; label: string }[];
    }) => (
      <select id={id} value={value ?? ""} onChange={(event) => onValueChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    ),
    Skeleton: (props: ComponentProps<"div">) => <div {...props} />,
    Card: Container,
    CardContent: Container,
    CardFooter: Container,
    CardHeader: Container,
    AlertDialog: Container,
    AlertDialogAction: Button,
    AlertDialogCancel: Button,
    AlertDialogContent: Container,
    AlertDialogDescription: Container,
    AlertDialogFooter: Container,
    AlertDialogHeader: Container,
    AlertDialogTitle: Container,
    Dialog: Container,
    DialogContent: Container,
    DialogDescription: Container,
    DialogHeader: Container,
    DialogTitle: Container,
    Select: Container,
    SelectContent: Container,
    SelectGroup: Container,
    SelectItem: Container,
    SelectTrigger: Container,
    SelectValue: Container,
    ToggleGroup: Container,
    ToggleGroupItem: Button,
  };
});

import { CreditChoice } from "./CreditChoice";

i18n.activate("en");

i18n.activate("en");

const status = {
  canManage: true,
  creditPurchasesEnabled: true,
  byokPriceCents: 1000,
  byokFreeUntil: "2030-01-15T12:00:00.000Z",
  trialAvailable: false,
  trialDays: 7,
};

const adminPlan = {
  id: "pro",
  name: "Pro",
  description: "Fast everyday AI bots.",
  kind: "subscription" as const,
  currency: "inr",
  monthlyPriceMinor: 49_900,
  annualPriceMinor: 499_000,
  includedCreditCents: 1500,
  includedPlatformTokens: 20_000,
  computerAllowanceCents: 500,
  computerSize: "standard",
  providerPlanMonthlyId: null,
  providerPlanAnnualId: null,
  features: [],
  sortOrder: 10,
  active: true,
  isDefaultStarter: false,
};

const assign = vi.fn();

/** Sends one frame on the open notifications stream, as the server does after a write commits. */
let sendFrame: ((frame: { type: string }) => void) | undefined;
const notifications = {
  subscribe: vi.fn(async (_input: unknown, { signal }: { signal: AbortSignal }) =>
    (async function* () {
      while (!signal.aborted) {
        const frame = await new Promise<{ type: string } | null>((resolve) => {
          sendFrame = resolve;
          signal.addEventListener("abort", () => resolve(null), { once: true });
        });
        if (frame) yield frame;
      }
    })(),
  ),
};

async function renderChoice(choice: object = status) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <CreditChoice status={choice as never} client={{ billing, notifications } as never} />,
    );
    await flush();
  });
  return { container, root };
}

function buttonWithText(container: HTMLElement, text: string) {
  return Array.from(container.querySelectorAll("button")).find((button) =>
    button.textContent?.includes(text),
  );
}

function type(input: HTMLInputElement | null, value: string) {
  if (!input) throw new Error("missing input");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function enterCard(container: HTMLElement) {
  await settle(() => buttonWithText(container, "Credit or debit card")?.click());
  await settle(() => {
    type(container.querySelector('input[autocomplete="cc-number"]'), "4111 1111 1111 1111");
    type(container.querySelector('input[autocomplete="cc-exp"]'), "12 / 40");
    type(container.querySelector('input[autocomplete="cc-csc"]'), "123");
    type(container.querySelector('input[autocomplete="cc-name"]'), "Test Payer");
    type(container.querySelector('input[autocomplete="tel"]'), "9123456780");
  });
}

async function settle(action: () => void) {
  await act(async () => {
    action();
    await flush();
  });
}

function fillCheckout(container: HTMLElement) {
  container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
}

beforeEach(() => {
  vi.stubGlobal("location", { assign });
  billing.plans.mockResolvedValue([adminPlan]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  accountMenuDisabled.length = 0;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});

it("re-enables the admin plan choice after the payment page opens outside", async () => {
  billing.startPlanCheckout.mockResolvedValue({ url: "https://checkout.example/plan" });
  const { container, root } = await renderChoice();
  const pickPlan = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  expect(pickPlan?.disabled).toBe(false);

  await settle(() => pickPlan?.click());
  expect(container.textContent).toContain("Configure your plan");
  expect(container.textContent).toContain("Total due today");
  fillCheckout(container);
  await enterCard(container);

  const confirm = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  await settle(() => confirm?.click());

  expect(assign).toHaveBeenCalledWith("https://checkout.example/plan");
  expect(confirm?.disabled).toBe(false);
  expect(accountMenuDisabled.at(-1)).toBe(false);
  act(() => root.unmount());
  container.remove();
});

it("shows admin plan prices and not the old hardcoded cards", async () => {
  const { container, root } = await renderChoice();
  expect(container.textContent).toContain("Pro");
  expect(container.textContent).toContain("₹4,990");
  expect(container.textContent).not.toContain("Your own AI");
  expect(container.textContent).not.toContain("AI included");
  expect(container.textContent).not.toContain("$12");
  expect(container.textContent).not.toContain("$20");
  expect(container.textContent).not.toContain("ChatGPT");
  act(() => root.unmount());
  container.remove();
});

it("shows no hardcoded prices when there are no admin plans", async () => {
  billing.plans.mockResolvedValueOnce([]);
  const { container, root } = await renderChoice();
  expect(container.textContent).toContain("No plans are available right now.");
  expect(container.textContent).toContain("Try again");
  expect(container.textContent).toContain("Continue");
  expect(container.textContent).not.toContain("Your own AI");
  expect(container.textContent).not.toContain("AI included");
  expect(container.textContent).not.toContain("$12");
  expect(container.textContent).not.toContain("$20");
  act(() => root.unmount());
  container.remove();
});

function manageBillingButton(container: HTMLElement) {
  return Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Manage billing",
  );
}

const portalStatus = { ...status, hasCustomer: true, state: "canceled" };

it("opens the billing portal for an owner of a canceled plan", async () => {
  const url = "https://billing.example/portal";
  billing.portal.mockResolvedValue({ url });
  const { container, root } = await renderChoice(portalStatus);

  await settle(() => manageBillingButton(container)?.click());

  expect(billing.portal).toHaveBeenCalledOnce();
  expect(assign).toHaveBeenCalledWith(url);
  act(() => root.unmount());
  container.remove();
});

it.each<Partial<BillingStatus>>([
  { canManage: false },
  { hasCustomer: false },
  { state: "none" },
  { state: "trialing" },
  { state: "active" },
])("hides Manage billing with %o", async (overrides) => {
  const { container, root } = await renderChoice({ ...portalStatus, ...overrides });

  expect(manageBillingButton(container)).toBeUndefined();

  act(() => root.unmount());
  container.remove();
});

it("disables billing actions while opening the portal and re-enables them on failure", async () => {
  const portal = deferred<{ url: string }>();
  billing.portal.mockReturnValue(portal.promise);
  const { container, root } = await renderChoice(portalStatus);
  const manage = manageBillingButton(container);

  await settle(() => manage?.click());
  expect(manage?.disabled).toBe(true);
  const subscribe = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  expect(subscribe?.disabled).toBe(true);

  await settle(() => portal.reject(new Error("Portal unavailable")));
  expect(toast.error).toHaveBeenCalledWith("Could not open billing");
  expect(assign).not.toHaveBeenCalled();
  expect(manage?.disabled).toBe(false);
  expect(subscribe?.disabled).toBe(false);

  act(() => root.unmount());
  container.remove();
});

it("shows weekly and monthly limits on hosted plan cards", async () => {
  const { container, root } = await renderChoice({ ...status, canManage: true });
  expect(container.textContent).toContain("Weekly and monthly limits");
  expect(container.textContent).not.toContain("20,000");
  expect(container.textContent).not.toContain("tokens a week");
  act(() => root.unmount());
  container.remove();
});

it("pays a card on the page with the bank's code typed here, never sending the card to us", async () => {
  billing.startPlanCheckout.mockResolvedValue({
    url: "https://rzp.io/i/sub_1",
    checkout: {
      keyId: "rzp_test_123",
      subscriptionId: "sub_1",
      name: "Pro",
      amountMinor: 499_000,
      currency: "INR",
    },
  });
  billing.refresh.mockResolvedValue({ access: true });
  const createPayment = vi.fn();
  const submitOTP = vi.fn();
  window.Razorpay = class {
    handlers = new Map<string, (payload?: unknown) => void>();
    on(event: string, handler: (payload?: unknown) => void) {
      this.handlers.set(event, handler);
    }
    emit() {}
    getCardFlows(_iin: string, callback: (flows: { otp: boolean }) => void) {
      callback({ otp: true });
    }
    createPayment(data: unknown, options: unknown) {
      createPayment(data, options);
      this.handlers.get("payment.otp.required")?.();
    }
    submitOTP(otp: string) {
      submitOTP(otp);
      this.handlers.get("payment.success")?.({ razorpay_payment_id: "pay_1" });
    }
    resendOTP() {}
  } as never;
  const { container, root } = await renderChoice({ ...status, canManage: true });
  await settle(() => buttonWithText(container, "Subscribe")?.click());
  fillCheckout(container);
  await enterCard(container);
  await settle(() => buttonWithText(container, "Subscribe")?.click());

  expect(JSON.stringify(billing.startPlanCheckout.mock.calls)).not.toContain("4111");
  expect(createPayment).toHaveBeenCalledWith(
    expect.objectContaining({
      subscription_id: "sub_1",
      amount: 499_000,
      method: "card",
      "card[number]": "4111111111111111",
      "card[expiry_month]": "12",
      "card[expiry_year]": "40",
      "card[cvv]": "123",
      "card[name]": "Test Payer",
      contact: "9123456780",
    }),
    { nativeotp: true },
  );
  expect(container.querySelector('[data-testid="card-verify"]')?.textContent).toContain(
    "Enter the code from your bank",
  );

  await settle(() =>
    type(container.querySelector('input[autocomplete="one-time-code"]'), "123456"),
  );
  await settle(() => buttonWithText(container, "Verify")?.click());

  expect(submitOTP).toHaveBeenCalledWith("123456");
  expect(toast.success).toHaveBeenCalledWith("Payment received");
  expect(assign).toHaveBeenCalledWith("/app");
  act(() => root.unmount());
  container.remove();
});

it("asks for the card fields it cannot use before starting checkout", async () => {
  const { container, root } = await renderChoice({ ...status, canManage: true });
  await settle(() => buttonWithText(container, "Subscribe")?.click());
  fillCheckout(container);
  await enterCard(container);
  await settle(() =>
    type(container.querySelector('input[autocomplete="cc-number"]'), "4111 1111 1111 1112"),
  );
  await settle(() => buttonWithText(container, "Subscribe")?.click());

  expect(billing.startPlanCheckout).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Enter a valid card number");
  act(() => root.unmount());
  container.remove();
});

it("opens UPI checkout on a phone instead of a QR the phone cannot scan", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14)");
  billing.startPlanCheckout.mockResolvedValue({
    url: "https://rzp.io/i/plink_1",
    checkout: {
      keyId: "rzp_test_123",
      orderId: "order_1",
      amountMinor: 49900,
      currency: "INR",
      name: "Pro",
      email: "billing@example.test",
      qrCodeId: "qr_1",
      qrImageUrl: "https://rzp.io/i/qr_1.png",
    },
  });
  billing.refresh.mockResolvedValue({ access: true, balanceUsd: 4.99 });
  const open = vi.fn();
  let capturedOptions: Record<string, unknown> | undefined;
  window.Razorpay = class {
    constructor(options: Record<string, unknown>) {
      capturedOptions = options;
    }
    open() {
      open();
      (capturedOptions?.handler as () => void)?.();
    }
  } as never;

  const { container, root } = await renderChoice({ ...status, canManage: true });
  const pickPlan = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  await settle(() => pickPlan?.click());
  fillCheckout(container);
  const confirm = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  await settle(() => confirm?.click());

  expect(open).toHaveBeenCalledOnce();
  expect(container.querySelector('img[src="https://rzp.io/i/qr_1.png"]')).toBeNull();
  expect(capturedOptions).toMatchObject({
    hidden: { contact: true, email: true },
    prefill: { email: "billing@example.test", method: "upi" },
  });
  act(() => root.unmount());
  container.remove();
});

it("does not open Razorpay when desktop UPI checkout returns no QR", async () => {
  billing.startPlanCheckout.mockResolvedValue({
    url: "https://rzp.io/i/plink_1",
    checkout: {
      keyId: "rzp_test_123",
      orderId: "order_1",
      amountMinor: 49900,
      currency: "INR",
      name: "Pro",
    },
  });
  const open = vi.fn();
  window.Razorpay = class {
    open() {
      open();
    }
  } as never;

  const { container, root } = await renderChoice({ ...status, canManage: true });
  const pickPlan = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  await settle(() => pickPlan?.click());
  fillCheckout(container);
  const confirm = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  await settle(() => confirm?.click());

  expect(open).not.toHaveBeenCalled();
  expect(container.querySelector('[data-testid="direct-upi-qr"] img')).toBeNull();
  expect(toast.error).toHaveBeenCalledWith("Could not create the UPI QR. Try again.");
  act(() => root.unmount());
  container.remove();
});

it("draws the UPI QR on the same page without the provider's poster or popup", async () => {
  billing.startPlanCheckout.mockResolvedValue({
    url: "https://rzp.io/i/plink_1",
    checkout: {
      keyId: "rzp_test_123",
      orderId: "order_1",
      amountMinor: 49900,
      currency: "INR",
      name: "Pro",
      qrCodeId: "qr_1",
      qrImageUrl: "https://rzp.io/i/qr_1.png",
      upiQrPayload: "upi://pay?pa=desk@razorpay&am=499.00&tr=qr_1",
    },
  });
  billing.refresh.mockResolvedValue({ access: true, balanceUsd: 4.99 });
  const open = vi.fn();
  window.Razorpay = class {
    open() {
      open();
    }
  } as never;

  const { container, root } = await renderChoice({ ...status, canManage: true });
  const pickPlan = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  await settle(() => pickPlan?.click());
  fillCheckout(container);

  const confirm = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  await settle(() => confirm?.click());

  expect(open).not.toHaveBeenCalled();
  expect(container.querySelector('[data-testid="direct-upi-qr"] svg[role="img"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="direct-upi-qr"] img')).toBeNull();

  const paidBtn = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "I’ve completed payment",
  );
  await settle(() => paidBtn?.click());

  expect(billing.refresh).toHaveBeenCalledOnce();
  expect(assign).toHaveBeenCalledWith("/app");
  act(() => root.unmount());
  container.remove();
});

it("closes the UPI QR by itself once the server signals the payment", async () => {
  billing.startPlanCheckout.mockResolvedValue({
    url: "https://rzp.io/i/plink_1",
    checkout: {
      keyId: "rzp_test_123",
      orderId: "order_1",
      amountMinor: 49900,
      currency: "INR",
      name: "Pro",
      qrCodeId: "qr_1",
      qrImageUrl: "https://rzp.io/i/qr_1.png",
      upiQrPayload: "upi://pay?pa=desk@razorpay&am=499.00&tr=qr_1",
    },
  });
  billing.refresh.mockResolvedValue({ access: true });
  const { container, root } = await renderChoice({ ...status, canManage: true });
  await settle(() => buttonWithText(container, "Subscribe")?.click());
  fillCheckout(container);
  await settle(() => buttonWithText(container, "Subscribe")?.click());
  expect(container.querySelector('[data-testid="direct-upi-qr"] svg[role="img"]')).not.toBeNull();
  expect(notifications.subscribe).toHaveBeenCalledOnce();

  await settle(() => sendFrame?.({ type: "organizations" }));

  expect(billing.refresh).toHaveBeenCalledOnce();
  expect(toast.success).toHaveBeenCalledWith("Payment received");
  expect(assign).toHaveBeenCalledWith("/app");
  expect(container.querySelector('[data-testid="direct-upi-qr"] svg[role="img"]')).toBeNull();
  act(() => root.unmount());
  container.remove();
});

it("refreshes billing when phone checkout closes after the order is already paid", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14)");
  billing.startPlanCheckout.mockResolvedValue({
    url: "https://rzp.io/i/plink_1",
    checkout: {
      keyId: "rzp_test_123",
      orderId: "order_1",
      amountMinor: 49900,
      currency: "INR",
      name: "Pro",
    },
  });
  billing.refresh.mockResolvedValue({ access: true, balanceUsd: 4.99 });
  window.Razorpay = class {
    constructor(private readonly options: { modal: { ondismiss: () => void } }) {}
    open() {
      this.options.modal.ondismiss();
    }
  } as never;

  const { container, root } = await renderChoice({ ...status, canManage: true });
  const pickPlan = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  await settle(() => pickPlan?.click());
  fillCheckout(container);
  const confirm = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Subscribe",
  );
  await settle(() => confirm?.click());

  expect(billing.refresh).toHaveBeenCalledOnce();
  expect(assign).toHaveBeenCalledWith("/app");
  act(() => root.unmount());
  container.remove();
});
