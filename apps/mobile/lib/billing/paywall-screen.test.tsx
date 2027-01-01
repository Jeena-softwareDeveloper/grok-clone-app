// @vitest-environment jsdom
import { notifyManager } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Paywall from "../../app/paywall";
import { queryClient } from "../query/query";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  back: vi.fn(),
  dismissible: undefined as string | undefined,
}));

vi.mock("../platform/app-version", () => ({ analyticsAppVersion: () => undefined }));
vi.mock("../layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("../layout/content-bottom-inset", () => ({ useContentBottomInset: () => 0 }));
vi.mock("../i18n/i18n", () => ({ useDateLocale: () => "en-US" }));
vi.mock("../native/native", () => ({
  useMobileTokens: () => ({
    background: "#fff",
    foreground: "#000",
    mutedForeground: "#666",
    card: "#f5f5f5",
    border: "#ddd",
    primary: "#00f",
    primaryForeground: "#fff",
    success: "#0a0",
    faintForeground: "#999",
    muted: "#eee",
  }),
}));
vi.mock("../platform/open-url", () => ({ openExternalUrl: vi.fn() }));
vi.mock("../auth/api-auth", () => ({ signOut: vi.fn() }));
vi.mock("../auth/auth-routing", () => ({ replaceWithSignIn: vi.fn() }));
vi.mock("../calls/call-session", () => ({ endCallBeforeSessionEnd: vi.fn() }));
vi.mock("../thread/send/unsent-send-warning", () => ({
  confirmUnsentSendLoss: vi.fn(async () => true),
}));
vi.mock("../spaces/organizations", () => ({
  activeOrganization: () => null,
  organizationSwitchActions: () => [],
  useOrganizations: () => ({ data: undefined }),
}));
vi.mock("../../components/inbox/organization-menu", () => ({
  useOrganizationMenuAction: () => vi.fn(),
}));
vi.mock("../../components/settings/account-deletion", () => ({
  useAccountDeletion: () => ({ pending: false, error: null, request: vi.fn(), dialog: null }),
}));
vi.mock("../../components/bots/bot-avatar", () => ({ BotAvatar: () => null }));
vi.mock("../../components/native/glass-icon-button", () => ({ GlassIconButton: () => null }));
vi.mock("../../components/native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../../components/ui/loading-indicator", () => ({
  LoadingIndicator: () => <span>Loading</span>,
}));
vi.mock("../../components/ui/load-failure", () => ({ LoadFailure: () => <span>Error</span> }));
vi.mock("../../components/native/native-action-button", () => ({
  NativeActionButton: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ dismissible: mocks.dismissible }),
  useRouter: () => ({ back: mocks.back, push: vi.fn() }),
  useFocusEffect: (callback: () => undefined | (() => void)) => {
    useEffect(() => callback(), [callback]);
  },
}));
vi.mock("../api/api", () => ({
  rpc: mocks.rpc,
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-1",
  captureApiRequestContext: async () => ({
    apiBase: "https://app.example.test",
    sessionGeneration: 1,
    headers: { "x-jeenora-space-id": "space-1" },
  }),
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../platform/app-foreground", () => ({ useAppForeground: () => true }));
vi.mock("@expo/ui/community/menu", () => ({
  MenuView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    Text: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
    Pressable: View,
    ScrollView: View,
    Alert: { alert: vi.fn() },
    BackHandler: { addEventListener: () => ({ remove: vi.fn() }) },
    Linking: { openURL: vi.fn() },
    StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  };
});

notifyManager.setScheduler((callback) => callback());

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  queryClient.clear();
  mocks.dismissible = undefined;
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

const sent = (method: string) => mocks.rpc.mock.calls.filter(([name]) => name === method);

it("opens the app when the signed-in account already has a plan", async () => {
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "billing/refresh")
      return {
        state: "active",
        access: true,
        canManage: true,
        hasCustomer: true,
        funding: "credits",
        referral: null,
      };
    throw new Error(`Unexpected ${method}`);
  });

  await act(async () => root.render(<Paywall />));
  await vi.waitFor(() => expect(mocks.back).toHaveBeenCalled());
  expect(container.textContent).not.toContain("No plan yet");
  expect(sent("billing/refresh").length).toBeGreaterThan(0);
  expect(sent("billing/plans")).toHaveLength(0);
  expect(sent("billing/startPlanCheckout")).toHaveLength(0);
});

it("shows no prices or purchase actions and lets a paid account refresh into the app", async () => {
  let paid = false;
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "billing/refresh")
      return paid
        ? {
            state: "active",
            access: true,
            canManage: true,
            hasCustomer: true,
            funding: "credits",
            referral: null,
          }
        : { state: "none", access: false, canManage: true, hasCustomer: false, referral: null };
    throw new Error(`Unexpected ${method}`);
  });

  await act(async () => root.render(<Paywall />));
  await vi.waitFor(() => expect(container.textContent).toContain("No plan yet"));

  expect(container.textContent).not.toContain("₹");
  expect(container.textContent).not.toContain("Subscribe");
  expect(sent("billing/plans")).toHaveLength(0);
  expect(sent("billing/startPlanCheckout")).toHaveLength(0);

  paid = true;
  const buttons = () => [...container.querySelectorAll("button")];
  await act(async () =>
    buttons()
      .find((b) => b.textContent === "Refresh")!
      .click(),
  );

  await vi.waitFor(() => expect(mocks.back).toHaveBeenCalled());
  expect(container.textContent).not.toContain("You're all set");
});
