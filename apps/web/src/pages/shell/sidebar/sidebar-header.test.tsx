// @vitest-environment jsdom

import type { RakazoDesktop } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SidebarHeader } from "./sidebar-header";

vi.mock("../../../components/IconTooltip", () => ({
  IconTooltip: ({ children }: { children: ReactNode }) => children,
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete window.rakazoDesktop;
  vi.unstubAllGlobals();
});

const noop = () => undefined;

function renderHeader(mini = false) {
  act(() =>
    root.render(
      <SidebarHeader
        mini={mini}
        createMenuOpen={false}
        setCreateMenuOpen={noop}
        onSearch={noop}
        setBotsSidebarCollapsedPref={noop}
        bots={[]}
        setMobileSidebarOpen={noop}
        setPanel={noop}
        navigate={noop}
        openNewSection={noop}
        setNewSpaceOpen={noop}
        openAgentImport={noop}
        setCreateBotOpen={noop}
      />,
    ),
  );
  return host.firstElementChild!;
}

it.each([
  ["in a browser", undefined],
  ["with a native Windows frame", { platform: "win32", nativeWindowFrame: true } as RakazoDesktop],
] as const)("uses the compact header %s", (_surface, desktop) => {
  window.rakazoDesktop = desktop;
  const header = renderHeader();
  const leading = header.firstElementChild!;
  expect(leading.querySelector('[data-testid="jeenora-logo-greet"]')).not.toBeNull();
  expect(header.textContent).not.toContain("Jeenora Desk");
  expect(header.querySelector('[data-testid="sidebar-search-trigger"]')).not.toBeNull();
  expect(header.querySelector('[data-testid="create-menu-trigger"]')).not.toBeNull();
  expect(header.querySelector('[data-testid="minimize-bots-sidebar"]')).toBeNull();
  expect(header.querySelector('[aria-label="Activity"]')).toBeNull();
  expect(header.classList).toContain("h-14");

  const miniHeader = renderHeader(true);
  expect(miniHeader.classList).toContain("pt-0.5");
  expect(miniHeader.classList).not.toContain("pt-5");
});

it("clears the macOS traffic lights with the rail disabled", () => {
  window.rakazoDesktop = { platform: "darwin" } as RakazoDesktop;
  const header = renderHeader();
  const spacer = header.querySelector<HTMLDivElement>('div.app-drag[aria-hidden="true"]');
  expect(spacer?.style.width).toBe("72px");

  expect(renderHeader(true).classList).toContain("pt-5");
});

it("shows frameless Linux controls with the rail disabled", () => {
  window.rakazoDesktop = { platform: "linux" } as RakazoDesktop;
  const header = renderHeader();
  const chrome = header.querySelector("div.app-drag");
  const buttons = [...(chrome?.querySelectorAll("button") ?? [])];
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "Close",
    "Minimize",
    "Fullscreen",
  ]);

  expect(renderHeader(true).classList).toContain("pt-5");
});

it("hops out and says Hii! when clicking the testing header logo", () => {
  const header = renderHeader();
  const logoButton = header.querySelector<HTMLButtonElement>('[data-testid="jeenora-logo-greet"]');
  expect(logoButton).not.toBeNull();
  act(() => {
    logoButton?.click();
  });
  const stage = document.body.querySelector('[data-testid="jeenora-logo-greeting-stage"]');
  expect(stage?.textContent).toContain("Hii!");
  act(() => {
    stage?.querySelector<HTMLButtonElement>("button")?.click();
  });
  expect(document.body.querySelector('[data-testid="jeenora-logo-greeting-stage"]')).toBeNull();
});
