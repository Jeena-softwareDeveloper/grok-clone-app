// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { flush } from "@rakazo/core/test-async";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createQueryRoot as createRoot } from "../../lib/query/query-root.test-support";

const toastError = vi.hoisted(() => vi.fn());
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
    cn: (...classes: unknown[]) => classes.filter(Boolean).join(" "),
    toast: { error: toastError },
    Skeleton: (props: ComponentProps<"div">) => <div {...props} />,
    SectionHeading: Container,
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
    Disclosure: ({
      summary,
      open,
      onOpenChange,
      children,
    }: {
      summary?: ReactNode;
      open?: boolean;
      onOpenChange?: (next: boolean) => void;
      children?: ReactNode;
    }) => (
      <div>
        <button type="button" onClick={() => onOpenChange?.(!open)}>
          {summary}
        </button>
        {open ? children : null}
      </div>
    ),
    Select: Container,
    SelectContent: Container,
    SelectGroup: Container,
    SelectItem: Container,
    SelectTrigger: Container,
    SelectValue: Container,
    ToggleGroup: Container,
    ToggleGroupItem: Button,
    Spinner: () => null,
  };
});

import type { RpcClient } from "../../lib/query/rpc";
import { createSpaceRpc } from "../../lib/query/rpc";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import { BillingSettingsPanel } from "./BillingSettingsPanel";

/** A trialing own-key plan whose trial can be ended from the panel. */
const status = {
  funding: "byok",
  state: "trialing",
  canManage: true,
  creditPurchasesEnabled: true,
  byokPriceCents: 2000,
  balanceUsd: 0,
  monthlyAmountCents: null,
  computerHoursLeft: 2,
  cancelAtPeriodEnd: false,
  trialAvailable: false,
};

const requests: Array<{ url: string; spaceId: string | null }> = [];
let trialEnded = false;

beforeEach(() => {
  i18n.activate("en");
  trialEnded = false;
  localStorage.setItem("rakazo:space-id", "space-a");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request, init?: RequestInit) => {
      requests.push({
        url: request.url,
        spaceId: new Headers(init?.headers ?? request.headers).get("x-jeenora-space-id"),
      });
      if (request.url.endsWith("/billing/endTrial")) {
        trialEnded = true;
        return Response.json({ json: {} });
      }
      if (request.url.endsWith("/billing/computerUsage")) {
        return Response.json({
          json: {
            computers: [],
            otherHours: trialEnded ? 0 : 1,
          },
        });
      }
      return Response.json({
        json: trialEnded ? { ...status, state: "active", computerHoursLeft: 25 } : status,
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  requests.length = 0;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});

/** The shell binds its window's space, which is what `client` names. */
function panel(client: RpcClient, spaceId: string) {
  return (
    <SpaceRpcProvider spaceId={spaceId}>
      <BillingSettingsPanel client={client} />
    </SpaceRpcProvider>
  );
}

function button(container: HTMLElement, label: string) {
  const found = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === label,
  );
  expect(found, `button ${label}`).toBeDefined();
  return found!;
}

it("sends the panel's confirmations to the space it opened for", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(panel(createSpaceRpc("space-a"), "space-a"));
    await flush();
  });

  // The panel loaded this organization's status.
  expect(requests[0]).toMatchObject({
    url: expect.stringContaining("/billing/status"),
    spaceId: "space-a",
  });

  // Another tab selects another organization while this panel stays open.
  await vi.waitFor(() => expect(container.textContent).toContain("Hours by computer"));
  localStorage.setItem("rakazo:space-id", "space-b");
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "rakazo:space-id" }));
  });

  await act(async () => {
    button(container, "Hours by computer").click();
    await flush();
  });
  await vi.waitFor(() => expect(container.textContent).toContain("Other computers"));

  await act(async () => {
    button(container, "Start plan now").click();
  });
  // The confirmation quotes the price the panel loaded, not the new organization's.
  expect(container.textContent).toMatch(/charged \$20(\.00)? today/);
  await act(async () => {
    button(container, "Start plan").click();
    await flush();
  });

  const endTrial = requests.find(({ url }) => url.endsWith("/billing/endTrial"));
  expect(endTrial).toMatchObject({ spaceId: "space-a" });
  await vi.waitFor(() => expect(container.textContent).toContain("No computer hours used yet"));
  const usageReads = requests.filter(({ url }) => url.endsWith("/billing/computerUsage"));
  expect(usageReads.map(({ spaceId }) => spaceId)).toEqual(["space-a", "space-a"]);
  act(() => root.unmount());
  container.remove();
});

it("acts on the window's space when another tab switched before the panel opened", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // This window shows space-a; another tab selected space-b before Billing opened here.
  const client = createSpaceRpc("space-a");
  localStorage.setItem("rakazo:space-id", "space-b");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(panel(client, "space-a"));
    await flush();
  });
  expect(requests[0]).toMatchObject({
    url: expect.stringContaining("/billing/status"),
    spaceId: "space-a",
  });

  await vi.waitFor(() => expect(container.textContent).toContain("Start plan now"));
  await act(async () => {
    button(container, "Start plan now").click();
  });
  await act(async () => {
    button(container, "Start plan").click();
    await flush();
  });
  const endTrial = requests.find(({ url }) => url.endsWith("/billing/endTrial"));
  expect(endTrial).toMatchObject({ spaceId: "space-a" });
  act(() => root.unmount());
  container.remove();
});

it("opens the billing portal of the window's space, and says so when it cannot", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const managed = {
    state: "active",
    canManage: true,
    canOpenPortal: true,
    hasCustomer: true,
    seats: 1,
  };
  let portalFails = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request, init?: RequestInit) => {
      requests.push({
        url: request.url,
        spaceId: new Headers(init?.headers ?? request.headers).get("x-jeenora-space-id"),
      });
      if (request.url.endsWith("/billing/portal") && portalFails)
        return Response.json({ json: { message: "down" } }, { status: 500 });
      return Response.json({
        json: request.url.endsWith("/billing/portal") ? { url: "about:blank#portal" } : managed,
      });
    }),
  );
  const assign = vi.fn();
  vi.stubGlobal("location", { ...window.location, assign });
  localStorage.setItem("rakazo:space-id", "space-b");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(panel(createSpaceRpc("space-a"), "space-a"));
    await flush();
  });

  await vi.waitFor(() => expect(container.textContent).toContain("Manage"));
  await act(async () => {
    button(container, "Manage").click();
    await flush();
  });
  expect(toastError).toHaveBeenCalledExactlyOnceWith("Could not open billing");
  expect(button(container, "Manage").disabled).toBe(false);

  portalFails = false;
  await act(async () => {
    button(container, "Manage").click();
    await flush();
  });
  expect(assign).toHaveBeenCalledExactlyOnceWith("about:blank#portal");
  expect(toastError).toHaveBeenCalledOnce();
  expect(requests.filter(({ url }) => url.endsWith("/billing/portal"))).toEqual([
    expect.objectContaining({ spaceId: "space-a" }),
    expect.objectContaining({ spaceId: "space-a" }),
  ]);
  act(() => root.unmount());
  container.remove();
});

it("keeps showing loaded billing if a later refresh fails", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const client = createSpaceRpc("space-a");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  root.queryClient.setDefaultOptions({ queries: { retry: false } });
  const fetch = vi
    .fn()
    .mockResolvedValue(
      Response.json({ json: { state: "active", canManage: false, hasCustomer: true, seats: 1 } }),
    );
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(panel(client, "space-a")));
  await vi.waitFor(() => expect(container.textContent).toContain("Active"));
  fetch.mockImplementation(async (request: Request) => {
    if (String(request.url).includes("/billing/status")) {
      return Response.json({ json: { message: "down" } }, { status: 500 });
    }
    return Response.json({
      json: { state: "active", canManage: false, hasCustomer: true, seats: 1 },
    });
  });
  await act(async () => {
    await root.queryClient.refetchQueries();
    await flush();
  });
  expect(container.textContent).toContain("Active");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  act(() => root.unmount());
  container.remove();
});

it("shows admin plans and custom credits on hosted billing", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const url = String(request.url);
      if (url.endsWith("/me") || url.includes("/me?")) {
        return Response.json({ json: { saasMode: "hosted_only" } });
      }
      if (url.includes("/billing/plans")) {
        return Response.json({
          json: [
            {
              id: "pro",
              name: "Pro",
              kind: "subscription",
              currency: "inr",
              monthlyPriceMinor: 49900,
            },
            {
              id: "credits",
              name: "Credits",
              kind: "credit_pack",
              currency: "inr",
              monthlyPriceMinor: 1000,
            },
          ],
        });
      }
      if (url.includes("/billing/quoteTopUp")) {
        return Response.json({ json: { amountMinor: 300, currency: "inr", tokens: 34 } });
      }
      return Response.json({
        json: {
          state: "none",
          access: true,
          canManage: true,
          hasCustomer: true,
          funding: "credits",
        },
      });
    }),
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(panel(createSpaceRpc("space-a"), "space-a"));
    await flush();
  });
  await vi.waitFor(() => expect(container.textContent).toContain("Pro"));
  expect(container.textContent).toContain("Subscribe");
  expect(container.textContent).toContain("Add credits");
  expect(container.textContent).toContain("Minimum ₹299");
  expect(container.textContent).toContain("₹299");
  expect(container.textContent).toContain("₹599");
  expect(container.textContent).toContain("₹999");
  expect(container.textContent).toContain("₹1,999");
  expect(container.querySelectorAll("input")).toHaveLength(0);
  expect(container.textContent).not.toContain("34");
  expect(container.textContent).not.toContain("tokens");
  expect(container.textContent).not.toContain("$20");
  expect(container.textContent).not.toContain("Manage");
  act(() => root.unmount());
  container.remove();
});

it("shows the paid hosted plan and captured payment", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const url = String(request.url);
      if (url.endsWith("/me") || url.includes("/me?")) {
        return Response.json({ json: { saasMode: "hosted_only" } });
      }
      if (url.includes("/billing/plans")) {
        return Response.json({
          json: [
            {
              id: "pro",
              name: "Pro",
              kind: "subscription",
              currency: "inr",
              monthlyPriceMinor: 1000,
            },
          ],
        });
      }
      if (url.includes("/billing/quoteTopUp")) {
        return Response.json({ json: { amountMinor: 300, currency: "inr", tokens: 34 } });
      }
      return Response.json({
        json: {
          state: "active",
          access: true,
          canManage: true,
          hasCustomer: true,
          funding: "credits",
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
        },
      });
    }),
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(panel(createSpaceRpc("space-a"), "space-a"));
    await flush();
  });
  await vi.waitFor(() => expect(container.textContent).toContain("Active"));
  expect(container.textContent).toContain("Pro");
  expect(container.textContent).toContain("Payments");
  expect(container.textContent).toContain("Paid");
  expect(container.textContent).not.toContain("Subscribe");
  act(() => root.unmount());
  container.remove();
});

it("syncs a captured hosted payment when billing opens", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const url = String(request.url);
      urls.push(url);
      if (url.endsWith("/me") || url.includes("/me?")) {
        return Response.json({ json: { saasMode: "hosted_only" } });
      }
      if (url.includes("/billing/plans")) {
        return Response.json({
          json: [
            {
              id: "pro",
              name: "Pro",
              kind: "subscription",
              currency: "inr",
              monthlyPriceMinor: 1000,
            },
          ],
        });
      }
      return Response.json({
        json: {
          state: url.includes("/billing/refresh") ? "active" : "none",
          access: true,
          canManage: true,
          hasCustomer: true,
          funding: "credits",
          hostedPlanId: url.includes("/billing/refresh") ? "pro" : undefined,
          hostedPlanName: url.includes("/billing/refresh") ? "Pro" : undefined,
        },
      });
    }),
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(panel(createSpaceRpc("space-a"), "space-a"));
    await flush();
  });
  await vi.waitFor(() => expect(urls.some((url) => url.includes("/billing/refresh"))).toBe(true));
  await vi.waitFor(() => expect(container.textContent).toContain("Active"));
  act(() => root.unmount());
  container.remove();
});

it("keeps hosted checkout closed until name and address are filled", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const url = String(request.url);
      if (url.endsWith("/me") || url.includes("/me?")) {
        return Response.json({ json: { saasMode: "hosted_only" } });
      }
      if (url.includes("/billing/plans")) {
        return Response.json({
          json: [
            {
              id: "pro",
              name: "Pro",
              kind: "subscription",
              currency: "inr",
              monthlyPriceMinor: 1000,
            },
          ],
        });
      }
      return Response.json({
        json: {
          state: "none",
          access: true,
          canManage: true,
          hasCustomer: true,
          funding: "credits",
        },
      });
    }),
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(panel(createSpaceRpc("space-a"), "space-a"));
    await flush();
  });
  await vi.waitFor(() => expect(container.textContent).toContain("Subscribe"));
  await act(async () => {
    button(container, "Subscribe").click();
    await flush();
  });
  expect(container.textContent).toContain("Configure your plan");
  expect(button(container, "Subscribe").disabled).toBe(true);
  act(() => root.unmount());
  container.remove();
});
