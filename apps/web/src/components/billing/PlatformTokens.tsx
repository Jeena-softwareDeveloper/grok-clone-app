import { Trans, useLingui } from "@lingui/react/macro";
import type { PlatformTokenBalance } from "@rakazo/contracts";
import { limitLeftPercent } from "@rakazo/contracts";
import { formatResetWait } from "@rakazo/i18n/billing";
import { Progress } from "@rakazo/ui-web";
import { SettingsCard } from "../settings/SettingsRows";
import { useBilling } from "./SubscriptionGate";

export function usePlatformTokens() {
  const { status } = useBilling();
  return status?.platformTokens ?? null;
}

function UsageMeter({
  label,
  usedPercent,
  resetsAt,
  finished,
}: {
  label: string;
  usedPercent: number;
  resetsAt?: string;
  finished: string;
}) {
  const { t } = useLingui();
  const left = limitLeftPercent(usedPercent);
  const low = left <= 10;
  const reset = resetsAt ? formatResetWait(resetsAt) : "";
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-body-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className={low ? "tabular-nums text-warning" : "tabular-nums text-foreground"}>
          {t`${left}% left`}
        </span>
      </div>
      <Progress
        value={left}
        aria-label={label}
        className={
          low
            ? "mt-1.5 [&_[data-slot=progress-indicator]]:bg-warning"
            : "mt-1.5 [&_[data-slot=progress-indicator]]:bg-link"
        }
      />
      {left === 0 ? <p className="mt-1.5 text-label text-muted-foreground">{finished}</p> : null}
      {reset ? (
        <p className="mt-1 text-label text-muted-foreground">{t`Resets in ${reset}`}</p>
      ) : null}
    </div>
  );
}

export function PlatformTokensCard({ tokens }: { tokens: PlatformTokenBalance }) {
  const { t } = useLingui();
  const week = tokens.weekUsedPercent;
  const month = tokens.monthUsedPercent;
  if (week === undefined && month === undefined) return null;
  return (
    <SettingsCard data-testid="platform-tokens">
      <div className="grid grid-cols-2 gap-x-5 gap-y-3">
        {week !== undefined ? (
          <UsageMeter
            label={t`Weekly`}
            usedPercent={week}
            resetsAt={tokens.weekResetsAt}
            finished={t`This week's usage is finished.`}
          />
        ) : null}
        {month !== undefined ? (
          <UsageMeter
            label={t`Monthly`}
            usedPercent={month}
            resetsAt={tokens.monthResetsAt}
            finished={t`This month's usage is finished.`}
          />
        ) : null}
      </div>
      {tokens.topUpTokens ? (
        <p className="mt-3 text-body-sm text-muted-foreground">
          <Trans>Extra usage left</Trans>
        </p>
      ) : null}
    </SettingsCard>
  );
}

export function PlatformTokensSummary() {
  const { status } = useBilling();
  const tokens = status?.platformTokens;
  if (!tokens) return null;
  const hasLimits = tokens.weekUsedPercent !== undefined || tokens.monthUsedPercent !== undefined;
  return (
    <div className="mb-4">
      {hasLimits ? (
        <PlatformTokensCard tokens={tokens} />
      ) : status.hostedPlanId ? null : (
        <p className="text-body text-muted-foreground">
          <Trans>No plan is active.</Trans>
        </p>
      )}
      {!hasLimits && tokens.topUpTokens ? (
        <p className="mt-2 text-body-sm text-muted-foreground">
          <Trans>Extra usage left</Trans>
        </p>
      ) : null}
    </div>
  );
}
