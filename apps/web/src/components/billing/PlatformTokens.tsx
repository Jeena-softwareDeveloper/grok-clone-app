import { Trans, useLingui } from "@lingui/react/macro";
import type { PlatformTokenBalance } from "@rakazo/contracts";
import { SettingsCard } from "../settings/SettingsRows";
import { useBilling } from "./SubscriptionGate";

export function formatPlatformTokens(value: number, locale?: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
    Math.max(0, Math.floor(value)),
  );
}

export function usePlatformTokens() {
  const { status } = useBilling();
  return status?.platformTokens ?? null;
}

export function PlatformTokensCard({ tokens }: { tokens: PlatformTokenBalance }) {
  const { t, i18n } = useLingui();
  const count = (value: number) => formatPlatformTokens(value, i18n.locale);
  const rows = [
    { label: t`LLM`, value: tokens.usedByService.llm },
    { label: t`Cloud computer`, value: tokens.usedByService.computer },
    { label: t`Voice`, value: tokens.usedByService.voice },
    { label: t`Image and video`, value: tokens.usedByService.media },
  ];
  return (
    <SettingsCard data-testid="platform-tokens">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-body-sm text-muted-foreground">
          <Trans>Tokens left</Trans>
        </span>
        <span className="text-heading3 font-medium tabular-nums text-foreground">
          {count(tokens.remainingTokens)}
        </span>
      </div>
      <dl className="mt-3 divide-y divide-border text-body-sm">
        <div className="flex justify-between gap-3 py-2">
          <dt className="text-muted-foreground">
            <Trans>Used</Trans>
          </dt>
          <dd className="tabular-nums">{count(tokens.usedTokens)}</dd>
        </div>
        {rows
          .filter((row) => row.value > 0)
          .map((row) => (
            <div key={row.label} className="flex justify-between gap-3 py-2">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="tabular-nums">{count(row.value)}</dd>
            </div>
          ))}
      </dl>
    </SettingsCard>
  );
}

export function PlatformTokensSummary() {
  const tokens = usePlatformTokens();
  if (!tokens) return null;
  return (
    <div className="mb-4">
      <PlatformTokensCard tokens={tokens} />
    </div>
  );
}
