import { useLingui } from "@lingui/react/macro";
import { limitLeftPercent } from "@rakazo/contracts";
import { formatResetWait } from "@rakazo/i18n/billing";
import { useBilling } from "./SubscriptionGate";

/** A short usage warning. Hidden while usage is comfortable or billing is off. */
export function UsageAlert() {
  const { t } = useLingui();
  const { status } = useBilling();
  const tokens = status?.platformTokens;
  if (!tokens) return null;
  const week = tokens.weekUsedPercent;
  const month = tokens.monthUsedPercent;
  const weekLeft = week === undefined ? undefined : limitLeftPercent(week);
  const monthDone = month === 100;
  const weekDone = weekLeft === 0;
  const extraLeft = (tokens.topUpTokens ?? 0) > 0;
  if (extraLeft) {
    if (weekLeft === undefined || weekLeft > 10 || weekDone) return null;
  } else if (!weekDone && !monthDone && (weekLeft === undefined || weekLeft > 10)) return null;
  const resetAt = monthDone && !extraLeft ? tokens.monthResetsAt : tokens.weekResetsAt;
  const reset = resetAt ? formatResetWait(resetAt) : "";
  const finished = !extraLeft && (weekDone || monthDone);
  const text =
    !extraLeft && monthDone
      ? t`This month's usage is finished.`
      : !extraLeft && weekDone
        ? t`This week's usage is finished.`
        : t`${weekLeft}% of this week's usage left.`;
  return (
    <p
      role="status"
      data-testid="usage-alert"
      className={`rounded-2xl border border-border bg-card px-4 py-3 text-body text-foreground ${finished ? "animate-in fade-in-0 duration-150 motion-reduce:animate-none" : ""}`}
    >
      {text}
      {finished ? ` ${t`You can't send a message until usage is available again.`}` : null}
      {reset ? ` ${t`Resets in ${reset}`}` : null}
    </p>
  );
}
