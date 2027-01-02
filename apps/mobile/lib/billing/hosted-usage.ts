import type { BillingStatus } from "@rakazo/contracts";
import { useSpaceChanges } from "../api/roster-signals";
import { rpcQuery } from "../query/query";
import { useScreenQuery } from "../query/screen-query";

/** Hosted usage, re-read when the server says it changed. */
export function useHostedUsage(enabled: boolean) {
  const status = useScreenQuery(rpcQuery("billing/refresh"), { enabled });
  useSpaceChanges("usage", () => status.refetch(), enabled);
  return (status.data ?? null) as BillingStatus | null;
}

export function hostedUsageFinished(status: BillingStatus | null | undefined) {
  const tokens = status?.platformTokens;
  if (!tokens || (tokens.topUpTokens ?? 0) > 0) return false;
  return tokens.weekUsedPercent === 100 || tokens.monthUsedPercent === 100;
}
