// @vitest-environment jsdom

import type { MessageBlock } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveActivityCard } from "./CollaborationMarker";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const bots = [{ id: "bot-1", name: "Chief", color: "#9b5de5" }];

function renderActivity(blocks: MessageBlock[], startedAt?: string) {
  act(() =>
    root.render(
      <LiveActivityCard
        bots={bots}
        messages={[{ id: "progress:run-1", blocks }]}
        startedAt={startedAt}
        showAvatars={false}
      />,
    ),
  );
  return host.querySelector('[data-testid="live-activity"]')!;
}

it.each([
  [
    {
      kind: "progress",
      text: "Running: python3 -c \"import urllib.request, json; print('testing network')\"",
      activity: true,
      phase: "tool",
      detail: "Shell",
      elapsedSec: 53,
    },
    "Checking network…",
  ],
  [
    {
      kind: "progress",
      text: "Searching the web: rakazo latest release notes",
      activity: true,
      phase: "tool",
      detail: "Web search",
      elapsedSec: 12,
    },
    "Searching for “rakazo latest release notes”…",
  ],
  [
    {
      kind: "progress",
      text: "Opening page: https://www.example.com/apps/list",
      activity: true,
      phase: "tool",
      detail: "Browser navigate",
    },
    "Opening example.com…",
  ],
  [
    {
      kind: "progress",
      text: "Opening app: /usr/bin/firefox --private",
      activity: true,
      phase: "tool",
      detail: "Launch app",
    },
    "Working on computer…",
  ],
  [
    {
      kind: "progress",
      text: "Operating the computer",
      activity: true,
      phase: "tool",
      detail: "Computer act",
      status: "Comparing app ratings.",
    },
    "Comparing app ratings…",
  ],
  [
    {
      kind: "progress",
      text: "",
      activity: true,
      phase: "thinking",
      status: "Comparing app ratings",
    },
    "Comparing app ratings…",
  ],
  [
    {
      kind: "progress",
      text: "Searching your apps",
      activity: true,
      phase: "tool",
      detail: "Searching your apps",
    },
    "Searching your apps…",
  ],
  [
    {
      kind: "progress",
      text: "Reading /etc/hosts",
      activity: true,
      phase: "tool",
      detail: "Read file",
    },
    "Reading files…",
  ],
  [
    {
      kind: "progress",
      text: "Running on your computer: ls -la",
      activity: true,
      phase: "tool",
      detail: "User computer shell",
    },
    "Working on computer…",
  ],
  [
    {
      kind: "progress",
      text: "",
      activity: true,
      phase: "thinking",
      elapsedSec: 8,
    },
    "Thinking…",
  ],
] as [MessageBlock, string][])(
  "renders a single-line human-readable status row without raw command, badge, timer, or steps (%#)",
  (block, expectedText) => {
    const row = renderActivity([block], "2020-01-01T00:00:00.000Z");
    const status = row.querySelector('[role="status"]')!;
    expect(status.textContent).toBe(expectedText);
    expect(status.classList).toContain("truncate");
    expect(status.classList).toContain("whitespace-nowrap");
    expect(row.querySelector('[data-testid="live-activity-detail"]')).toBeNull();
    expect(row.textContent).toBe(expectedText);
    expect(row.textContent).not.toMatch(/python3|urllib|53s|1 step|Shell/i);
    expect(row.querySelector(".rakazo-group-avatar")).toBeNull();
  },
);

it("shows who is working when the chat header does not already show that bot", () => {
  act(() =>
    root.render(
      <LiveActivityCard
        bots={bots}
        messages={[
          {
            id: "progress:run-1",
            blocks: [
              { kind: "progress", text: "", activity: true, phase: "thinking", elapsedSec: 8 },
            ],
          },
        ]}
        showAvatars
      />,
    ),
  );
  const row = host.querySelector('[data-testid="live-activity"]')!;
  expect(row.querySelector(".rakazo-group-avatar")).not.toBeNull();
  expect(row.querySelector('[role="status"]')?.textContent).toBe("Thinking…");
});
