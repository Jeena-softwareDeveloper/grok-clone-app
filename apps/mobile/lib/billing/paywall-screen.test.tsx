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
  alert: vi.fn(),
  back: vi.fn(),
  openExternalUrl: vi.fn(),
  purchasesAllowed: false,
  webPlanLink: false,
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
vi.mock("./store-billing", () => ({
  usePurchasesAllowed: () => mocks.purchasesAllowed,
  useWebPlanLinkAllowed: () => mocks.webPlanLink,
}));
vi.mock("./in-page-checkout", () => ({
  useInPageCheckout: () => ({ open: vi.fn(), modal: null }),
}));
vi.mock("../platform/open-url", () => ({ openExternalUrl: mocks.openExternalUrl }));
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
    Alert: { alert: mocks.alert },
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
  mocks.purchasesAllowed = false;
  mocks.webPlanLink = false;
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

async function render() {
  await act(async () => root.render(<Paywall />));
}

const sent = (method: string) => mocks.rpc.mock.calls.filter(([name]) => name === method);

it("opens the web to choose a plan on an install that cannot sell plans but is not from Google Play", async () => {
  mocks.webPlanLink = true;
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "billing/status")
      return { state: "none", access: false, canManage: true, hasCustomer: false, referral: null };
    throw new Error(`Unexpected ${method}`);
  });

  await render();
  await vi.waitFor(() => expect(container.textContent).toContain("No plan yet"));
  const webBtn = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Choose a plan on the web",
  );
  await act(async () => webBtn!.click());
  expect(mocks.openExternalUrl).toHaveBeenCalledWith("https://app.example.test");
});

it("shows only a Refresh notice and hides plans, billing portal, and web links on Google Play", async () => {
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "billing/status")
      return {
        state: "past_due",
        access: false,
        canManage: true,
        hasCustomer: true,
        funding: "credits",
        creditPurchasesEnabled: true,
        referral: null,
      };
    if (method === "billing/refresh")
      return {
        state: "active",
        access: true,
        canManage: true,
        hasCustomer: true,
        funding: "credits",
        creditPurchasesEnabled: true,
        referral: null,
      };
    throw new Error(`Unexpected ${method}`);
  });

  await render();
  await vi.waitFor(() => expect(container.textContent).toContain("No plan yet"));

  expect(container.textContent).toContain("Plans can't be bought in this app.");
  expect(container.textContent).not.toContain("Subscribe");
  expect(container.textContent).not.toContain("Manage billing");
  expect(container.textContent).not.toContain("Self-hosting guide");
  expect(sent("billing/plans")).toHaveLength(0);
  expect(mocks.openExternalUrl).not.toHaveBeenCalled();

  expect(container.textContent).not.toContain("Choose a plan on the web");

  const refreshBtn = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Refresh",
  );
  expect(refreshBtn).toBeTruthy();

  await act(async () => refreshBtn!.click());
  expect(sent("billing/refresh")).toHaveLength(1);
  await vi.waitFor(() => expect(container.textContent).toContain("You're all set"));
});
