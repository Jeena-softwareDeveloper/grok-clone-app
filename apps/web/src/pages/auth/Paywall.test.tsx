// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { flush } from "@rakazo/core/test-async";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const selected = vi.hoisted(() => ({
  checkout: vi.fn(),
  portal: vi.fn(),
  selectFunding: vi.fn(),
  purchaseCredits: vi.fn(),
  plans: vi.fn(),
  startPlanCheckout: vi.fn(),
}));

// The global client follows the space another tab selected last.
vi.mock("../../components/legal/LegalLinks", () => ({
  useLegalLinks: () => ({
    privacy: "https://example.test/privacy",
    terms: "https://example.test/terms",
    refunds: "https://example.test/refunds",
  }),
  LegalLinks: () => null,
}));

vi.mock("../../lib/query/rpc", () => ({
  rpc: { billing: selected },
  clearSpaceSelection: () => undefined,
}));
vi.mock("../../components/account/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("./Auth", () => ({
  submitClass: "",
  AuthFrame: ({
    children,
    onSubmit,
  }: {
    children?: ReactNode;
    onSubmit: (event: { preventDefault: () => void }) => void;
  }) => <form onSubmit={(event) => onSubmit(event)}>{children}</form>,
}));
vi.mock("@rakazo/ui-web", () => {
  const Button = ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  );
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button,
    Field: Container,
    FieldLabel: Container,
    FieldError: ({ children }: { children?: ReactNode }) => <div role="alert">{children}</div>,
    Input: (props: ComponentProps<"input">) => <input {...props} />,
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
    toast: { error: vi.fn() },
    SectionHeading: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
    Card: Container,
    CardContent: Container,
    CardFooter: Container,
    CardHeader: Container,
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

import type { RpcClient } from "../../lib/query/rpc";
import { PaywallPage } from "./Paywall";

i18n.activate("en");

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

const pinned = {
  checkout: vi.fn(async () => ({ url: "https://checkout.example/plan" })),
  portal: vi.fn(async () => ({ url: "https://portal.example/" })),
  selectFunding: vi.fn(async () => ({ url: "https://checkout.example/funding" })),
  purchaseCredits: vi.fn(async () => ({ url: "https://checkout.example/credits" })),
  plans: vi.fn(async () => [adminPlan]),
  startPlanCheckout: vi.fn(async () => ({ url: "https://checkout.example/pro" })),
};
// The client of the space whose status (and prices) the page shows.
const client = { billing: pinned } as unknown as RpcClient;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("location", { assign: vi.fn() });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});

async function renderPaywall(status: Record<string, unknown>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<PaywallPage status={status as never} client={client} />);
    await flush();
  });
  return {
    container,
    click: async (selector: string) => {
      await act(async () => {
        (container.querySelector(selector) as HTMLElement).click();
        await flush();
      });
    },
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

it("sends the admin plan choice to the space whose prices it shows", async () => {
  const page = await renderPaywall({
    funding: null,
    canManage: true,
    creditPurchasesEnabled: true,
    byokPriceCents: 1000,
    trialAvailable: false,
    trialDays: 7,
  });
  expect(page.container.textContent).toContain("Pro");
  expect(page.container.textContent).toContain("₹4,990");
  expect(page.container.textContent).not.toContain("Your own AI");
  expect(page.container.textContent).not.toContain("AI included");
  expect(page.container.textContent).not.toContain("$12");
  expect(page.container.textContent).not.toContain("$20");
  const pickPlan = [...page.container.querySelectorAll("button")].find(
    (button) => button.textContent === "Subscribe",
  );
  await act(async () => {
    pickPlan?.click();
    await flush();
  });
  expect(page.container.textContent).toContain("Configure your plan");
  for (const [id, value] of [
    ["billing-full-name", "Jamie"],
    ["billing-address", "1 Main Street"],
  ] as const) {
    const input = page.container.querySelector<HTMLInputElement>(`#${id}`);
    if (!input) throw new Error(`Missing ${id}`);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  page.container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
  const confirm = [...page.container.querySelectorAll("button")].find(
    (button) => button.textContent === "Subscribe",
  );
  await act(async () => {
    confirm?.click();
    await flush();
  });
  expect(pinned.startPlanCheckout).toHaveBeenCalledWith(expect.objectContaining({ planId: "pro" }));
  expect(Object.values(selected).every((call) => call.mock.calls.length === 0)).toBe(true);
  page.cleanup();
});

it.each([
  { name: "checkout", state: "canceled", hasCustomer: false, call: pinned.checkout },
  { name: "portal", state: "unpaid", hasCustomer: true, call: pinned.portal },
  // A failed charge offers the portal instead of a second plan, on the plan choice too.
  { name: "portal", state: "past_due", hasCustomer: true, funding: "byok", call: pinned.portal },
])("sends the required paywall's $name to the space whose status it shows", async (variant) => {
  const page = await renderPaywall({
    ...("funding" in variant ? { funding: variant.funding } : {}),
    canManage: true,
    hasCustomer: variant.hasCustomer,
    state: variant.state,
    trialAvailable: false,
    trialDays: 7,
  });
  if (variant.name === "checkout") await page.click('button[type="submit"]');
  else if ("funding" in variant) {
    const manage = [...page.container.querySelectorAll("button")].find(
      (button) => button.textContent === "Manage billing",
    );
    await act(async () => {
      manage?.click();
      await flush();
    });
  } else await page.click('button[type="button"]');
  expect(variant.call).toHaveBeenCalledTimes(1);
  expect(Object.values(selected).every((call) => call.mock.calls.length === 0)).toBe(true);
  page.cleanup();
});

it("shows the admin plan and checks out that plan", async () => {
  const startPlanCheckout = vi.fn(async () => ({ url: "https://checkout.example/pro" }));
  const hostedClient = {
    billing: {
      ...pinned,
      plans: vi.fn(async () => [
        {
          id: "pro",
          name: "Pro",
          description: "Hosted Pro",
          kind: "subscription",
          currency: "inr",
          monthlyPriceMinor: 49900,
          annualPriceMinor: null,
          includedCreditCents: 1500,
          computerAllowanceCents: 500,
          computerSize: "standard",
          providerPlanMonthlyId: null,
          providerPlanAnnualId: null,
          features: ["Managed models"],
          sortOrder: 10,
          active: true,
          isDefaultStarter: false,
        },
      ]),
      startPlanCheckout,
    },
  } as unknown as RpcClient;

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <PaywallPage
        status={
          {
            funding: null,
            canManage: true,
            creditPurchasesEnabled: true,
            byokPriceCents: 1000,
            trialAvailable: false,
            trialDays: 7,
          } as never
        }
        client={hostedClient}
      />,
    );
    await flush();
  });
  await act(async () => {
    await flush();
  });

  expect(container.textContent).not.toContain("Your own AI");
  expect(container.textContent).toContain("Pro");
  const pickPlan = [...container.querySelectorAll("button")].find((btn) =>
    btn.textContent?.includes("Subscribe"),
  );
  expect(pickPlan).toBeDefined();
  await act(async () => {
    pickPlan?.click();
    await flush();
  });
  for (const [id, value] of [
    ["billing-full-name", "Jamie"],
    ["billing-address", "1 Main Street"],
  ] as const) {
    const input = container.querySelector<HTMLInputElement>(`#${id}`);
    if (!input) throw new Error(`Missing ${id}`);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
  const confirmBtn = [...container.querySelectorAll("button")].find((btn) =>
    btn.textContent?.includes("Subscribe"),
  );
  await act(async () => {
    confirmBtn?.click();
    await flush();
  });
  expect(startPlanCheckout).toHaveBeenCalledWith(
    expect.objectContaining({ planId: "pro", interval: "month" }),
  );
  act(() => root.unmount());
  container.remove();
});
