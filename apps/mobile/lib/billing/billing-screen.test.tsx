// @vitest-environment jsdom
import { deferred } from "@rakazo/core/test-async";
import { notifyManager } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BillingScreen from "../../app/(settings)/billing";
import { queryClient } from "../query/query";

const mocks = vi.hoisted(() => ({
  selectedSpace: "space-1",
  focused: true,
  locale: "en-US",
  rpc: vi.fn(),
  alert: vi.fn(),
}));
vi.mock("../platform/app-version", () => ({ analyticsAppVersion: () => undefined }));
vi.mock("../layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("../i18n/i18n", () => ({ useDateLocale: () => mocks.locale }));
vi.mock("./referral", () => ({ rememberReferral: vi.fn() }));
vi.mock("expo-router", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useIsFocused: () => mocks.focused,
  useFocusEffect: (callback: () => undefined | (() => void)) => {
    useEffect(() => callback(), [callback]);
  },
}));
vi.mock("../api/api", () => ({
  rpc: mocks.rpc,
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => mocks.selectedSpace,
  captureApiRequestContext: async (spaceId: string | null = mocks.selectedSpace) => ({
    apiBase: "https://app.example.test",
    sessionGeneration: 1,
    headers: spaceId ? { "x-jeenora-space-id": spaceId } : {},
  }),
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../platform/app-foreground", () => ({ useAppForeground: () => true }));
vi.mock("../../components/settings/settings-group", () => ({
  useStackedSettings: () => false,
  SettingsGroup: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  SettingsInputRow: () => null,
  SettingsRow: ({
    title,
    value,
    onPress,
    disabled,
  }: {
    title: string;
    value?: string;
    onPress?: () => void;
    disabled?: boolean;
  }) =>
    onPress ? (
      <button type="button" disabled={disabled} onClick={onPress}>
        {title}
      </button>
    ) : (
      <p>
        {title}
        {value == null ? null : ` ${value}`}
      </p>
    ),
}));
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    Platform: { OS: "web" },
    ScrollView: View,
    Alert: { alert: mocks.alert },
    Share: { share: vi.fn() },
    StyleSheet: { create: (styles: unknown) => styles },
  };
});

// Cache updates reach the screen inside act instead of on a later timer.
notifyManager.setScheduler((callback) => callback());

const status = {
  state: "active",
  access: true,
  canManage: true,
  canOpenPortal: true,
  hasCustomer: true,
  funding: "credits",
  balanceUsd: 0,
  monthlyAmountCents: null,
  creditPurchasesEnabled: true,
  referral: null,
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  queryClient.clear();
  mocks.selectedSpace = "space-1";
  mocks.focused = true;
  mocks.locale = "en-US";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function render() {
  await act(async () => root.render(<BillingScreen />));
}
const sent = (method: string) => mocks.rpc.mock.calls.filter(([name]) => name === method);

it.each([
  ["de-DE", 1234.5, "1.234,50\u00a0$"],
  ["en-US", 1234.5, "$1,234.50"],
  ["de-DE", undefined, "0,00\u00a0$"],
])("shows available credits without a price in %s for %s", async (locale, balanceUsd, amount) => {
  mocks.locale = locale;
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "me") return { saasMode: "byok" };
    if (method === "billing/status") return { ...status, balanceUsd };
    throw new Error(`Unexpected ${method}`);
  });

  await render();

  const rows = [...container.querySelectorAll("p")].map((row) => row.textContent);
  expect(rows).toContain("Available credits");
  expect(container.textContent).not.toContain(amount);
  expect(container.textContent).not.toContain("₹");
  expect(container.textContent).not.toContain("$");
});

it("does not alert over another page when the status read fails after leaving", async () => {
  const read = deferred<typeof status>();
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "me") return { saasMode: "byok" };
    if (method === "billing/status") return read.promise;
    throw new Error(`Unexpected ${method}`);
  });
  await render();
  mocks.focused = false;
  await render();
  await act(async () => read.reject(new Error("offline")));
  await act(async () => queryClient.cancelQueries());
  expect(mocks.alert).not.toHaveBeenCalled();
});

it("shows the hosted plan and payments but offers no way to pay", async () => {
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "me") return { saasMode: "hosted_only" };
    if (method === "billing/refresh")
      return {
        ...status,
        hostedPlanId: "pro",
        hostedPlanName: "Pro",
        recentPayments: [
          {
            id: "pay-1",
            createdAt: "2026-12-20T00:00:00.000Z",
            amountMinor: 1000,
            currency: "inr",
            status: "captured",
            planName: "Pro",
          },
        ],
        platformTokens: {
          remainingTokens: 100,
          usedTokens: 0,
          grantedTokens: 100,
          usedByService: { llm: 0, computer: 0, voice: 0, media: 0 },
          weekUsedPercent: 0,
          monthUsedPercent: 0,
        },
      };
    throw new Error(`Unexpected ${method}`);
  });
  await render();
  await vi.waitFor(() => expect(container.textContent).toContain("Pro"));
  expect(container.textContent).not.toContain("₹");
  expect(container.textContent).not.toContain("Subscribe");
  expect(container.textContent).toContain("100% left");
  expect(container.querySelectorAll("button")).toHaveLength(0);
  expect(sent("billing/plans")).toHaveLength(0);
  expect(sent("billing/quoteTopUp")).toHaveLength(0);
});

it("offers no cancel, resume or funding change for a managed subscription", async () => {
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "me") return { saasMode: "byok" };
    if (method === "billing/status")
      return {
        ...status,
        funding: "byok",
        balanceUsd: 5,
        canCancel: true,
        canResume: true,
        currentPeriodEndsAt: "2027-01-20T00:00:00.000Z",
      };
    throw new Error(`Unexpected ${method}`);
  });
  await render();
  await vi.waitFor(() => expect(container.textContent).toContain("Available credits"));
  expect(container.querySelectorAll("button")).toHaveLength(0);
  expect(sent("billing/cancelSubscription")).toHaveLength(0);
});

it("keeps an active hosted plan active without usage meters", async () => {
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "me") return { saasMode: "hosted_only" };
    if (method === "billing/refresh")
      return {
        ...status,
        state: "none",
        hostedPlanId: "max",
        hostedPlanName: "Max",
        platformTokens: {
          remainingTokens: 0,
          usedTokens: 0,
          grantedTokens: 0,
          usedByService: { llm: 0, computer: 0, voice: 0, media: 0 },
        },
      };
    throw new Error(`Unexpected ${method}`);
  });
  await render();
  await vi.waitFor(() => expect(container.textContent).toContain("Max"));
  expect(container.textContent).not.toContain("No plan is active.");
});

it("only says no plan is active when there is none", async () => {
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "me") return { saasMode: "hosted_only" };
    if (method === "billing/refresh")
      return {
        ...status,
        access: false,
        state: "none",
        hostedPlanId: null,
        hostedPlanName: null,
        platformTokens: {
          remainingTokens: 0,
          usedTokens: 0,
          grantedTokens: 0,
          usedByService: { llm: 0, computer: 0, voice: 0, media: 0 },
        },
      };
    throw new Error(`Unexpected ${method}`);
  });
  await render();
  await vi.waitFor(() => expect(container.textContent).toContain("No plan is active."));
  expect(container.querySelectorAll("button")).toHaveLength(0);
  expect(sent("billing/plans")).toHaveLength(0);
});
