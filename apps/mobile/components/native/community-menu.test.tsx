import { afterEach, describe, expect, it } from "vitest";
import { hasNativeAndroidMenu } from "./community-menu-android";

const originalExpo = (globalThis as { expo?: unknown }).expo;

afterEach(() => {
  (globalThis as { expo?: unknown }).expo = originalExpo;
});

describe("community-menu", () => {
  it("detects missing ExpoUI dropdown view configs on Android", () => {
    (globalThis as { expo?: unknown }).expo = {
      getViewConfig: () => undefined,
    };
    expect(hasNativeAndroidMenu("android")).toBe(false);

    (globalThis as { expo?: unknown }).expo = {
      getViewConfig: (_mod: string, view: string) =>
        view === "DropdownMenuPopupView" || view === "DropdownMenuGroupView" ? {} : undefined,
    };
    expect(hasNativeAndroidMenu("android")).toBe(true);

    (globalThis as { expo?: unknown }).expo = { getViewConfig: () => undefined };
    expect(hasNativeAndroidMenu("ios")).toBe(true);
  });
});
