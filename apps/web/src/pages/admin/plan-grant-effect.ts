import type { AdminCustomerRow, ByokTier } from "@rakazo/contracts";

const GRANT_TIERS: readonly string[] = ["standard", "pro", "max", "ultra"];
const GRANT_MONTH_MS = 30 * 86_400_000;

export type PlanGrantEffect =
  | { kind: "grants" | "extends"; endsAt: string }
  | { kind: "raises" | "covered"; endsAt: string; paidTier: string };

/** What saving a plan grant does for this customer, or null while the months are not valid. */
export function planGrantEffect(
  customer: Pick<AdminCustomerRow, "planStatus" | "planTier" | "compExpiresAt"> | undefined,
  tier: ByokTier,
  months: string,
  now = Date.now(),
): PlanGrantEffect | null {
  const count = Math.round(Number(months));
  if (!customer || !Number.isFinite(count) || count < 1) return null;
  // A grant of the tier already running extends from its end, as the server does.
  const from =
    customer.planTier === tier && customer.compExpiresAt
      ? Math.max(now, Date.parse(customer.compExpiresAt))
      : now;
  const endsAt = new Date(from + count * GRANT_MONTH_MS).toISOString();
  if (customer.planStatus !== "paid" && customer.planStatus !== "trialing") {
    // The same complimentary tier already running extends from its end.
    if (
      customer.planTier === tier &&
      customer.compExpiresAt &&
      Date.parse(customer.compExpiresAt) > now
    )
      return { kind: "extends", endsAt };
    return { kind: "grants", endsAt };
  }
  // A paid customer showing a grant's end is already raised by one.
  if (customer.compExpiresAt) return { kind: "extends", endsAt };
  const paidTier = customer.planTier ?? "standard";
  const raises =
    GRANT_TIERS.includes(paidTier) && GRANT_TIERS.indexOf(tier) > GRANT_TIERS.indexOf(paidTier);
  return { kind: raises ? "raises" : "covered", endsAt, paidTier };
}
