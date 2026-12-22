import { planWeekTokenAmounts } from "@rakazo/contracts";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
const MONTHLY_PERIOD_MS = 32 * DAY_MS;

type TokenWindow = { start: Date; end: Date };

function addUtcMonths(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  const day = next.getUTCDate();
  next.setUTCMonth(next.getUTCMonth() + months);
  if (next.getUTCDate() < day) next.setUTCDate(0);
  return next;
}

/** The billing month that contains `now`. A yearly period is split into months from its start. */
export function billingMonthWindow(
  periodStart: Date,
  periodEnd: Date,
  now: Date,
): TokenWindow | null {
  if (now < periodStart || now >= periodEnd) return null;
  if (periodEnd.getTime() - periodStart.getTime() <= MONTHLY_PERIOD_MS)
    return { start: periodStart, end: periodEnd };
  for (let month = 0; month < 24; month++) {
    const start = addUtcMonths(periodStart, month);
    const end = new Date(
      Math.min(addUtcMonths(periodStart, month + 1).getTime(), periodEnd.getTime()),
    );
    if (now >= start && now < end) return { start, end };
    if (start >= periodEnd) break;
  }
  return null;
}

/** Four weeks from the month start. The fourth week lasts until the month ends. */
export function billingWeekWindow(
  month: TokenWindow,
  now: Date,
): (TokenWindow & { index: number }) | null {
  if (now < month.start || now >= month.end) return null;
  const elapsed = now.getTime() - month.start.getTime();
  const index = Math.min(3, Math.floor(elapsed / WEEK_MS));
  const start = new Date(month.start.getTime() + index * WEEK_MS);
  const end =
    index < 3 ? new Date(Math.min(start.getTime() + WEEK_MS, month.end.getTime())) : month.end;
  if (now >= end) return null;
  return { index, start, end };
}

export function weekPlanTokens(monthlyTokens: number, weekIndex: number): number {
  return planWeekTokenAmounts(monthlyTokens)[Math.min(3, Math.max(0, weekIndex))] ?? 0;
}
