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
  const weekLeft = tokens.weekRemainingTokens ?? tokens.remainingTokens;
  const resetsAt = tokens.weekResetsAt
    ? new Intl.DateTimeFormat(i18n.locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(tokens.weekResetsAt))
    : null;
  return (
    <SettingsCard data-testid="platform-tokens">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-body-sm text-muted-foreground">
          {tokens.weeklyLimitTokens !== undefined ? (
            <Trans>Tokens left this week</Trans>
          ) : (
            <Trans>Tokens left</Trans>
          )}
        </span>
        <span className="text-heading3 font-medium tabular-nums text-foreground">
          {count(weekLeft)}
        </span>
      </div>
      <dl className="mt-3 divide-y divide-border text-body-sm">
        {tokens.weeklyLimitTokens !== undefined ? (
          <div className="flex justify-between gap-3 py-2">
            <dt className="text-muted-foreground">
              <Trans>Weekly limit</Trans>
            </dt>
            <dd className="tabular-nums">{count(tokens.weeklyLimitTokens)}</dd>
          </div>
        ) : null}
        {tokens.monthlyLimitTokens !== undefined ? (
          <div className="flex justify-between gap-3 py-2">
            <dt className="text-muted-foreground">
              <Trans>Monthly limit</Trans>
            </dt>
            <dd className="tabular-nums">{count(tokens.monthlyLimitTokens)}</dd>
          </div>
        ) : null}
        {resetsAt ? (
          <div className="flex justify-between gap-3 py-2">
            <dt className="text-muted-foreground">
              <Trans>Week resets</Trans>
            </dt>
            <dd className="tabular-nums">{resetsAt}</dd>
          </div>
        ) : null}
        {tokens.topUpTokens ? (
          <div className="flex justify-between gap-3 py-2">
            <dt className="text-muted-foreground">
              <Trans>Top-up left</Trans>
            </dt>
            <dd className="tabular-nums">{count(tokens.topUpTokens)}</dd>
          </div>
        ) : null}
        {tokens.weekRemainingTokens === 0 ? (
          <div className="py-2 text-muted-foreground">
            <Trans>This week's tokens are finished.</Trans>
          </div>
        ) : null}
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
