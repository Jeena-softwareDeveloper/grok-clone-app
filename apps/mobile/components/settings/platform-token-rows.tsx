import { useLingui } from "@lingui/react/macro";
import type { PlatformTokenBalance } from "@rakazo/contracts";
import { SettingsGroup, SettingsRow } from "./settings-group";

export function formatPlatformTokens(value: number, locale?: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
    Math.max(0, Math.floor(value)),
  );
}

export function PlatformTokenRows({
  tokens,
  compact = false,
}: {
  tokens: PlatformTokenBalance;
  compact?: boolean;
}) {
  const { t, i18n } = useLingui();
  const count = (value: number) => formatPlatformTokens(value, i18n.locale);
  const weekLeft = tokens.weekRemainingTokens ?? tokens.remainingTokens;
  const resetsAt = tokens.weekResetsAt
    ? new Intl.DateTimeFormat(i18n.locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(tokens.weekResetsAt))
    : null;
  const services = [
    { title: t`LLM`, value: tokens.usedByService.llm },
    { title: t`Cloud computer`, value: tokens.usedByService.computer },
    { title: t`Voice`, value: tokens.usedByService.voice },
    { title: t`Image and video`, value: tokens.usedByService.media },
  ].filter((row) => row.value > 0);
  return (
    <SettingsGroup>
      <SettingsRow
        accessible
        title={tokens.weeklyLimitTokens !== undefined ? t`Tokens left this week` : t`Tokens left`}
        value={count(weekLeft)}
        prominent
      />
      {compact ? null : (
        <>
          {tokens.weeklyLimitTokens !== undefined ? (
            <SettingsRow
              accessible
              title={t`Weekly limit`}
              value={count(tokens.weeklyLimitTokens)}
            />
          ) : null}
          {tokens.monthlyLimitTokens !== undefined ? (
            <SettingsRow
              accessible
              title={t`Monthly limit`}
              value={count(tokens.monthlyLimitTokens)}
            />
          ) : null}
          {resetsAt ? <SettingsRow accessible title={t`Week resets`} value={resetsAt} /> : null}
          {tokens.topUpTokens ? (
            <SettingsRow accessible title={t`Top-up left`} value={count(tokens.topUpTokens)} />
          ) : null}
          {tokens.weekRemainingTokens === 0 ? (
            <SettingsRow accessible title={t`This week's tokens are finished.`} />
          ) : null}
          <SettingsRow accessible title={t`Used`} value={count(tokens.usedTokens)} />
          {services.map((row) => (
            <SettingsRow key={row.title} accessible title={row.title} value={count(row.value)} />
          ))}
        </>
      )}
    </SettingsGroup>
  );
}
