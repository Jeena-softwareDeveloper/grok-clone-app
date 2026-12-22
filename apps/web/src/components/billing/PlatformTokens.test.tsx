// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { PlatformTokenBalance } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PlatformTokensCard, PlatformTokensSummary } from "./PlatformTokens";

const billing = vi.hoisted(() => ({
  tokens: null as PlatformTokenBalance | null,
}));
vi.mock("./SubscriptionGate", () => ({
  useBilling: () => ({ status: { platformTokens: billing.tokens } }),
}));

i18n.activate("en");

const tokens: PlatformTokenBalance = {
  remainingTokens: 4_000,
  usedTokens: 1_000,
  grantedTokens: 5_000,
  usedByService: { llm: 1_000, computer: 0, voice: 0, media: 0 },
  weeklyLimitTokens: 5_000,
  monthlyLimitTokens: 20_000,
  weekRemainingTokens: 4_000,
  weekResetsAt: "2030-01-08T00:00:00.000Z",
  monthResetsAt: "2030-02-01T00:00:00.000Z",
  weekUsedPercent: 20,
  monthUsedPercent: 5,
  topUpTokens: 1_000,
};

it("shows weekly and monthly percent left without token counts", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nProvider i18n={i18n}>
        <PlatformTokensCard tokens={tokens} />
      </I18nProvider>,
    );
  });
  expect(container.textContent).toContain("Weekly");
  expect(container.textContent).toContain("Monthly");
  expect(container.textContent).toContain("80% left");
  expect(container.textContent).toContain("95% left");
  expect(container.textContent).not.toContain("4,000");
  expect(container.textContent).not.toContain("tokens");
  act(() => root.unmount());
  container.remove();
});

it("says this week's usage is finished when the week is used up", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nProvider i18n={i18n}>
        <PlatformTokensCard
          tokens={{
            ...tokens,
            weekUsedPercent: 100,
            weekRemainingTokens: 0,
            remainingTokens: 1_000,
          }}
        />
      </I18nProvider>,
    );
  });
  expect(container.textContent).toContain("0% left");
  expect(container.textContent).toContain("This week's usage is finished.");
  expect(container.textContent).not.toContain("1,000");
  act(() => root.unmount());
  container.remove();
});

it("says extra usage is left without a token count", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nProvider i18n={i18n}>
        <PlatformTokensCard tokens={tokens} />
      </I18nProvider>,
    );
  });
  expect(container.textContent).toContain("Extra usage left");
  expect(container.textContent).not.toContain("1,000");
  act(() => root.unmount());
  container.remove();
});

it("says no plan is active when weekly and monthly limits are missing", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  billing.tokens = {
    remainingTokens: 0,
    usedTokens: 0,
    grantedTokens: 0,
    usedByService: { llm: 0, computer: 0, voice: 0, media: 0 },
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nProvider i18n={i18n}>
        <PlatformTokensSummary />
      </I18nProvider>,
    );
  });
  expect(container.textContent).toContain("No plan is active.");
  expect(container.textContent).not.toContain("% left");
  act(() => root.unmount());
  container.remove();
});
