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
        title={t`Tokens left`}
        value={count(tokens.remainingTokens)}
        prominent
      />
      {compact ? null : (
        <>
          <SettingsRow accessible title={t`Used`} value={count(tokens.usedTokens)} />
          {services.map((row) => (
            <SettingsRow key={row.title} accessible title={row.title} value={count(row.value)} />
          ))}
        </>
      )}
    </SettingsGroup>
  );
}
