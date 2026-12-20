// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const originalExpo = (globalThis as { expo?: unknown }).expo;
const state = vi.hoisted(() => ({
  platform: { OS: "android" },
  nativeMenu: vi.fn(),
  actionSheet: vi.fn(),
}));

vi.mock("react-native", () => ({
  Platform: state.platform,
  Pressable: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@expo/ui/community/menu", () => ({
  MenuView: (props: Record<string, unknown>) => {
    state.nativeMenu(props);
    return <div data-testid="native-menu" />;
  },
}));

vi.mock("../ui/android-action-sheet", () => ({
  AndroidActionSheet: (props: Record<string, unknown>) => {
    state.actionSheet(props);
    return <div data-testid="fallback-action-sheet" />;
  },
}));

import { hasNativeAndroidMenu, MenuView } from "./community-menu";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
  }
  root = null;
  container?.remove();
  container = null;
  state.platform.OS = "android";
  state.nativeMenu.mockReset();
  state.actionSheet.mockReset();
  (globalThis as { expo?: unknown }).expo = originalExpo;
});

describe("community-menu", () => {
  it("detects missing ExpoUI dropdown view configs on Android", () => {
    (globalThis as { expo?: unknown }).expo = {
      getViewConfig: () => undefined,
    };
    expect(hasNativeAndroidMenu()).toBe(false);

    (globalThis as { expo?: unknown }).expo = {
      getViewConfig: (_mod: string, view: string) =>
        view === "DropdownMenuPopupView" || view === "DropdownMenuGroupView" ? {} : undefined,
    };
    expect(hasNativeAndroidMenu()).toBe(true);

    state.platform.OS = "ios";
    (globalThis as { expo?: unknown }).expo = { getViewConfig: () => undefined };
    expect(hasNativeAndroidMenu()).toBe(true);
  });

  it("renders AndroidActionSheet fallback instead of native MenuView when view config is absent", () => {
    (globalThis as { expo?: unknown }).expo = {
      getViewConfig: () => undefined,
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <MenuView actions={[{ id: "one", title: "One" }]} title="Options">
          <span>Trigger</span>
        </MenuView>,
      );
    });
    expect(state.nativeMenu).not.toHaveBeenCalled();
    expect(state.actionSheet).toHaveBeenCalledWith(
      expect.objectContaining({ visible: false, title: "Options" }),
    );
  });
});
