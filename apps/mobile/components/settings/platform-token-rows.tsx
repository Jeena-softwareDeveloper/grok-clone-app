import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { PlatformTokenBalance } from "@rakazo/contracts";
import { limitLeftPercent } from "@rakazo/contracts";
import { formatResetWait } from "@rakazo/i18n/billing";
import { SettingsGroup, SettingsRow } from "./settings-group";

function UsageRow({
  title,
  usedPercent,
  resetsAt,
  finished,
}: {
  title: string;
  usedPercent: number;
  resetsAt?: string;
  finished: string;
}) {
  const { t } = useLingui();
  const remaining = limitLeftPercent(usedPercent);
  const reset = resetsAt ? formatResetWait(resetsAt) : "";
  return (
    <SettingsRow
      accessible
      title={title}
      detail={remaining === 0 ? finished : reset ? t`Resets in ${ph({ reset })}` : undefined}
      value={t`${ph({ remaining })}% left`}
      prominent
    />
  );
}

export function PlatformTokenRows({ tokens }: { tokens: PlatformTokenBalance }) {
  const { t } = useLingui();
  const hasLimits = tokens.weekUsedPercent !== undefined || tokens.monthUsedPercent !== undefined;
  if (!hasLimits && !tokens.topUpTokens) return null;
  return (
    <SettingsGroup>
      {tokens.weekUsedPercent !== undefined ? (
        <UsageRow
          title={t`Weekly`}
          usedPercent={tokens.weekUsedPercent}
          resetsAt={tokens.weekResetsAt}
          finished={t`This week's usage is finished.`}
        />
      ) : null}
      {tokens.monthUsedPercent === undefined ? null : (
        <UsageRow
          title={t`Monthly`}
          usedPercent={tokens.monthUsedPercent}
          resetsAt={tokens.monthResetsAt}
          finished={t`This month's usage is finished.`}
        />
      )}
      {tokens.topUpTokens ? <SettingsRow title={t`Extra usage left`} /> : null}
    </SettingsGroup>
  );
}
