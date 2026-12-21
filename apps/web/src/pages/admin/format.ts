export function formatMinorMoney(amountMinor: number, currency = "inr"): string {
  const code = currency.toUpperCase();
  const value = amountMinor / 100;
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${(amountMinor / 100).toFixed(2)} ${code}`;
  }
}

/** Shows a credit-ledger amount, stored in US cents, in the billing currency. */
export function formatCreditCents(cents: number, currency = "usd", exchangeRate = 1): string {
  if (currency.toLowerCase() === "usd") return `$${(cents / 100).toFixed(2)}`;
  return formatMinorMoney(Math.round(cents * exchangeRate), currency);
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
