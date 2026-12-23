// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { AvatarPackPicker } from "./avatar-pack-picker";

afterEach(() => {
  document.body.replaceChildren();
});

it("previews the brand logo for the General Bot style", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <AvatarPackPicker label="Bot style" value="organic" brandLogo onChange={() => undefined} />,
      );
    });
    const picker = container.querySelector('[data-testid="bot-style-select"]');
    expect(picker?.querySelector('[data-brand-logo="true"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
