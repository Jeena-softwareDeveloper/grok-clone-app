// @vitest-environment jsdom
import type {
  AdminConfig,
  AdminCredentialSummary,
  AdminCustomerRow,
  AdminDashboardSummary,
  AdminEnvCredentialStatus,
} from "@rakazo/contracts";
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  isAdmin: true,
  configUpdate: vi.fn(),
  summary: {
    totalUsers: 42,
    newUsersLast7d: 7,
    paidCustomers: 18,
    trialingCustomers: 3,
    complimentaryCustomers: 2,
    freeUsers: 21,
    pastDueCustomers: 0,
    suspendedOrganizations: 0,
    currency: "inr",
    totalRevenueMinor: 898200,
    revenueLast30dMinor: 249500,
    refundedLast30dMinor: 0,
    outstandingCreditCents: 12500,
    aiSpendLast30dCents: 6400,
    runsLast24h: 310,
    failedRunsLast24h: 4,
    activeAiCredentials: 2,
    activeBillingProvider: "test_gateway",
    saasMode: "hosted_only",
    freeTierEnabled: false,
    recentCustomers: [],
    recentPayments: [],
  } satisfies AdminDashboardSummary,
  config: {
    saasMode: "hosted_only",
    freeTierEnabled: false,
    starterCreditCents: 200,
    starterRefreshMonthly: false,
    billingProvider: "test_gateway",
    billingCurrency: "inr",
    defaultModelProvider: null,
    defaultModelId: null,
    availableBillingProviders: [{ id: "test_gateway", label: "Test Gateway", active: true }],
    signupEnabled: true,
  } satisfies AdminConfig,
  credentials: {
    saved: [],
    providers: [
      {
        category: "ai_model",
        provider: "google",
        label: "Google Gemini",
        vaultConfigured: false,
        envConfigured: true,
        activeSource: "env",
        supportsTest: true,
        availableModels: [
          { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
          { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
        ],
      },
      {
        category: "ai_model",
        provider: "openai",
        label: "OpenAI",
        vaultConfigured: false,
        envConfigured: false,
        activeSource: "none",
        supportsTest: true,
        availableModels: [{ id: "gpt-4o", label: "GPT-4o" }],
      },
      {
        category: "billing",
        provider: "razorpay",
        label: "Razorpay",
        vaultConfigured: false,
        envConfigured: false,
        activeSource: "none",
        supportsTest: false,
      },
      {
        category: "sandbox",
        provider: "e2b",
        label: "E2B Sandbox",
        vaultConfigured: false,
        envConfigured: true,
        activeSource: "env",
        supportsTest: false,
      },
    ],
    defaultModelProvider: "google",
    defaultModelId: "gemini-2.5-flash",
  } satisfies {
    saved: AdminCredentialSummary[];
    providers: AdminEnvCredentialStatus[];
    defaultModelProvider: string | null;
    defaultModelId: string | null;
  },
  customers: [
    {
      organizationId: "org_1",
      organizationName: "Jeena S",
      ownerUserId: "user_1",
      ownerName: "Jeena S",
      ownerEmail: "jeena22@gmail.com",
      planStatus: "paid",
      planTier: "standard",
      compExpiresAt: null,
      billingStatus: "active",
      creditBalanceCents: 1500,
      totalSpent30dCents: 200,
      totalPaidMinor: 49900,
      paymentCurrency: "inr",
      runsLast30d: 12,
      suspendedAt: null,
      suspendedReason: null,
      createdAt: "2026-12-01T00:00:00Z",
    },
  ] satisfies AdminCustomerRow[],
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("../../lib/query/rpc", () => {
  const rpc = {
    admin: {
      config: { update: state.configUpdate },
    },
  };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});

vi.mock("../../lib/query/query", async (importOriginal) => ({
  ...(await importOriginal<typeof Query>()),
  useSpaceQueries: () => ({
    me: {
      queryKey: () => ["me"],
      queryOptions: () => ({ queryKey: ["me"], queryFn: async () => ({ isAdmin: state.isAdmin }) }),
    },
    admin: {
      dashboard: {
        summary: {
          key: () => ["admin-summary"],
          queryKey: () => ["admin-summary"],
          queryOptions: () => ({
            queryKey: ["admin-summary"],
            queryFn: async () => state.summary,
          }),
        },
      },
      config: {
        get: {
          queryKey: () => ["admin-config"],
          queryOptions: () => ({
            queryKey: ["admin-config"],
            queryFn: async () => state.config,
          }),
        },
      },
      credentials: {
        list: {
          queryKey: () => ["admin-credentials"],
          queryOptions: () => ({
            queryKey: ["admin-credentials"],
            queryFn: async () => state.credentials,
          }),
        },
      },
      customers: {
        list: {
          key: () => ["admin-customers"],
          queryKey: (arg?: unknown) => ["admin-customers", arg],
          queryOptions: (arg?: unknown) => ({
            queryKey: ["admin-customers", arg],
            queryFn: async () => state.customers,
          }),
        },
        get: {
          key: () => ["admin-customer"],
          queryKey: (arg?: unknown) => ["admin-customer", arg],
          queryOptions: (arg?: unknown) => ({
            queryKey: ["admin-customer", arg],
            queryFn: async () => null,
          }),
        },
      },
    },
  }),
}));

vi.mock("../../lib/query/user-error", () => ({
  errorText: (error: unknown, fallback: string) =>
    error instanceof Error ? error.message : fallback,
}));
vi.mock("../../lib/auth/sign-out", () => ({
  useSignOut: () => ({ signingOut: false, logOut: vi.fn() }),
}));
vi.mock("../../components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));
vi.mock("../../components/WindowChrome", () => ({ WindowChrome: () => null }));
vi.mock("../../components/PageLoading", () => ({ PageLoading: () => null }));
vi.mock("../NotFound", () => ({ NotFoundPage: () => <div>404 Not Found</div> }));
vi.mock("@rakazo/ui-web", async () => {
  const React = await import("react");
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const ToggleContext = React.createContext<{
    onValueChange?: (next: string[]) => void;
  }>({});
  return {
    Badge: Pass,
    Button: ({
      variant: _v,
      size: _s,
      ...props
    }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
      <button type="button" {...props} />
    ),
    buttonVariants: () => "",
    Card: Pass,
    CardContent: Pass,
    CardHeader: Pass,
    CardTitle: Pass,
    Dialog: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
      open ? <div>{children}</div> : null,
    DialogContent: Pass,
    DialogHeader: Pass,
    DialogTitle: Pass,
    Empty: Pass,
    EmptyDescription: Pass,
    EmptyHeader: Pass,
    EmptyTitle: Pass,
    Field: Pass,
    FieldLabel: ({ children, htmlFor }: ComponentProps<"label">) => (
      <label htmlFor={htmlFor}>{children}</label>
    ),
    FormActions: Pass,
    Input: (props: ComponentProps<"input"> & { size?: string }) => {
      const { size: _size, ...rest } = props;
      return <input {...rest} />;
    },
    ListSearchInput: ({
      query,
      setQuery,
      label,
      placeholder,
    }: {
      query: string;
      setQuery: (q: string) => void;
      label: string;
      placeholder?: string;
    }) => (
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
    ),
    OptionSelect: ({
      value,
      onValueChange,
      options,
    }: {
      value: string | null;
      onValueChange: (val: string) => void;
      options: { value: string; label: string }[];
    }) => (
      <button type="button" onClick={() => onValueChange(options[0]?.value ?? value ?? "")}>
        {value}
      </button>
    ),
    SectionHeading: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
    Spinner: () => <span role="status" />,
    Switch: ({
      checked,
      onCheckedChange,
    }: {
      checked: boolean;
      onCheckedChange: (checked: boolean) => void;
    }) => (
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        onChange={(e) => onCheckedChange(e.target.checked)}
      />
    ),
    Table: ({ children }: { children?: ReactNode }) => <table>{children}</table>,
    TableBody: ({ children }: { children?: ReactNode }) => <tbody>{children}</tbody>,
    TableCell: ({ children }: { children?: ReactNode }) => <td>{children}</td>,
    TableHead: ({ children }: { children?: ReactNode }) => <th>{children}</th>,
    TableHeader: ({ children }: { children?: ReactNode }) => <thead>{children}</thead>,
    TableRow: ({ children }: { children?: ReactNode }) => <tr>{children}</tr>,
    ToggleGroup: ({
      children,
      onValueChange,
    }: {
      children?: ReactNode;
      onValueChange?: (next: string[]) => void;
    }) => <ToggleContext.Provider value={{ onValueChange }}>{children}</ToggleContext.Provider>,
    ToggleGroupItem: ({ value, children }: { value: string; children?: ReactNode }) => {
      const ctx = React.useContext(ToggleContext);
      return (
        <button type="button" onClick={() => ctx.onValueChange?.([value])}>
          {children}
        </button>
      );
    },
    toast: { success: state.toastSuccess, error: state.toastError },
  };
});

import type * as Query from "../../lib/query/query";
import { AdminConfigPage } from "./AdminConfigPage";
import { AdminCredentialsPage } from "./AdminCredentialsPage";
import { AdminCustomersPage } from "./AdminCustomersPage";
import { AdminDashboardPage } from "./AdminDashboardPage";
import { AdminEntryPage, AdminWorkspaceGuardPage } from "./AdminRedirectPage";
import { AdminRouteShell } from "./AdminShellPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

async function flushUi() {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await flush();
    });
  }
}

async function renderPage(node: ReactNode, initialEntries?: string[]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root?.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={initialEntries}>{node}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await flushUi();
  return container;
}

describe("Admin control center pages", () => {
  beforeEach(() => {
    state.isAdmin = true;
    state.configUpdate.mockReset().mockResolvedValue(state.config);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => root?.unmount());
      root = null;
    }
    container?.remove();
    container = null;
  });

  it("blocks non-admin visitors", async () => {
    state.isAdmin = false;
    const host = await renderPage(<AdminDashboardPage />);
    expect(host.textContent).toContain("Admin access required");
  });

  it("renders dashboard metrics for admins", async () => {
    const host = await renderPage(<AdminDashboardPage />);
    expect(host.textContent).toContain("42");
    expect(host.textContent).toContain("18");
    expect(host.textContent).toContain("Free starter tier off");
  });

  it("toggles optional free starter tier and saves config", async () => {
    const host = await renderPage(<AdminConfigPage />);
    const toggle = host.querySelector('input[role="switch"]') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    await act(async () => {
      toggle.click();
    });
    await flushUi();
    expect(toggle.checked).toBe(true);
    const submit = host.querySelector('button[type="submit"]') as HTMLButtonElement;
    await act(async () => {
      submit.click();
    });
    await flushUi();
    expect(state.configUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ saasMode: "hosted_only", freeTierEnabled: true }),
    );
  });

  it("routes admins straight to /admin from entry and blocks regular workspace pages", async () => {
    state.isAdmin = true;
    const entryHost = await renderPage(
      <Routes>
        <Route path="/" element={<AdminEntryPage />} />
        <Route path="/admin" element={<div>Admin console landing</div>} />
        <Route path="/app" element={<div>Regular workspace</div>} />
      </Routes>,
      ["/"],
    );
    expect(entryHost.textContent).toBe("Admin console landing");
  });

  it("redirects admins out of regular workspace routes to /admin", async () => {
    state.isAdmin = true;
    const guardHost = await renderPage(
      <Routes>
        <Route
          path="/app"
          element={
            <AdminWorkspaceGuardPage>
              <div>Regular workspace</div>
            </AdminWorkspaceGuardPage>
          }
        />
        <Route path="/admin" element={<div>Admin console landing</div>} />
      </Routes>,
      ["/app"],
    );
    expect(guardHost.textContent).toBe("Admin console landing");
  });

  it("keeps regular workspace access and entry routing for non-admin users", async () => {
    state.isAdmin = false;
    const entryHost = await renderPage(
      <Routes>
        <Route path="/" element={<AdminEntryPage />} />
        <Route path="/admin" element={<div>Admin console landing</div>} />
        <Route path="/app" element={<div>Regular workspace</div>} />
      </Routes>,
      ["/"],
    );
    expect(entryHost.textContent).toBe("Regular workspace");
  });

  it("renders regular workspace children for non-admin users inside AdminWorkspaceGuardPage", async () => {
    state.isAdmin = false;
    const guardHost = await renderPage(
      <Routes>
        <Route
          path="/app"
          element={
            <AdminWorkspaceGuardPage>
              <div>Regular workspace</div>
            </AdminWorkspaceGuardPage>
          }
        />
        <Route path="/admin" element={<div>Admin console landing</div>} />
      </Routes>,
      ["/app"],
    );
    expect(guardHost.textContent).toBe("Regular workspace");
  });

  it("keeps the sidebar fixed and light theme active across nested /admin routes", async () => {
    state.isAdmin = true;
    const host = await renderPage(
      <Routes>
        <Route path="/admin" element={<AdminRouteShell />}>
          <Route index element={<AdminDashboardPage />} />
          <Route path="settings" element={<AdminConfigPage />} />
        </Route>
      </Routes>,
      ["/admin"],
    );
    expect(host.querySelectorAll("aside[aria-label='Admin sidebar']").length).toBe(1);
    expect(host.querySelector("[data-theme='light']")).not.toBeNull();
    expect(host.textContent).toContain("SaaS control center");
  });

  it("filters supported credentials by LLM first and lets admins switch categories or search", async () => {
    const host = await renderPage(<AdminCredentialsPage />);
    expect(host.textContent).toContain("Google Gemini");
    expect(host.textContent).toContain("OpenAI");
    expect(host.textContent).not.toContain("Razorpay");
    expect(host.textContent).not.toContain("E2B Sandbox");

    const billingTab = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Billing"),
    );
    await act(async () => {
      billingTab?.click();
    });
    expect(host.textContent).toContain("Razorpay");
    expect(host.textContent).not.toContain("Google Gemini");

    const allTab = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.textContent?.startsWith("All"),
    );
    await act(async () => {
      allTab?.click();
    });
    expect(host.textContent).toContain("Google Gemini");
    expect(host.textContent).toContain("Razorpay");
    expect(host.textContent).toContain("E2B Sandbox");
  });

  it("places customer filters and search inside the layout header and renders stats cards", async () => {
    const host = await renderPage(<AdminCustomersPage />);
    const header = host.querySelector("header");
    expect(header?.textContent).toContain("Customers");
    expect(header?.textContent).toContain("All");
    expect(header?.textContent).toContain("Paid");
    expect(header?.querySelector("input[type='search']")).not.toBeNull();
    const main = host.querySelector("main");
    expect(main?.textContent).toContain("Total customers");
    expect(main?.textContent).toContain("42");
    expect(main?.textContent).toContain("Active plans");
    expect(main?.textContent).toContain("18 paid, 3 trialing, 2 complimentary");
    expect(main?.textContent).toContain("12 runs across 1 customers");
    expect(main?.textContent).toContain("jeena22@gmail.com");
  });

  it("lets admins save the customer default LLM directly in Credentials page and pick models visually", async () => {
    const host = await renderPage(<AdminCredentialsPage />);
    expect(host.textContent).toContain("Active customer default LLM");
    expect(host.textContent).toContain("Locked for customers");

    const saveDefaultButton = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Save default"),
    );
    await act(async () => {
      saveDefaultButton?.click();
    });
    expect(state.configUpdate).toHaveBeenCalledWith({
      defaultModelProvider: "google",
      defaultModelId: "gemini-2.5-flash",
    });

    const configureBtn = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Configure"),
    );
    await act(async () => {
      configureBtn?.click();
    });
    expect(host.textContent).toContain("Gemini 2.5 Flash");
    expect(host.textContent).toContain("Gemini 2.5 Pro");
  });
});
