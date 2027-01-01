import { useLingui } from "@lingui/react/macro";
import { limitLeftPercent } from "@rakazo/contracts";
import { formatResetWait } from "@rakazo/i18n/billing";
import { useBilling } from "./SubscriptionGate";

/** A short usage warning. Hidden while usage is comfortable or billing is off. */
export function UsageAlert() {
  const { t } = useLingui();
  const { status } = useBilling();
  const tokens = status?.platformTokens;
  const week = tokens?.weekUsedPercent;
  if (week === undefined) return null;
  const left = limitLeftPercent(week);
  if (left > 10) return null;
  const reset = tokens?.weekResetsAt ? formatResetWait(tokens.weekResetsAt) : "";
  const text =
    left === 0 ? t`This week's usage is finished.` : t`${left}% of this week's usage left.`;
  return (
    <p
      role="status"
      data-testid="usage-alert"
      className="rounded-2xl border border-border bg-card px-4 py-3 text-body text-foreground"
    >
      {text}
      {reset ? ` ${t`Resets in ${reset}`}` : null}
    </p>
  );
}
