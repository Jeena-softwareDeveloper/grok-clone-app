import { usdToCurrencyRate } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../../lib/query/query";
import { formatCreditCents } from "./format";

/** Billing currency chosen in platform configuration, with the exchange rate from US dollars. */
export function useAdminBillingCurrency() {
  const queries = useSpaceQueries();
  const ratesQuery = queries.admin.tokenRates?.get;
  const { data } = useQuery({
    ...(ratesQuery
      ? ratesQuery.queryOptions()
      : { queryKey: ["admin", "tokenRates", "unavailable"], queryFn: async () => null }),
    enabled: Boolean(ratesQuery),
  });
  const currency = (data?.billingCurrency ?? "inr").toLowerCase();
  const exchangeRate = data ? (data.exchangeRate ?? usdToCurrencyRate(currency, data)) : 1;
  const loaded = Boolean(data);
  return {
    currency,
    exchangeRate,
    loaded,
    creditMoney: (cents: number) =>
      loaded ? formatCreditCents(cents, currency, exchangeRate) : "—",
    /** US cents represented by an amount entered in the billing currency. */
    toUsdCents: (amount: number) =>
      exchangeRate > 0 ? Math.round((amount / exchangeRate) * 100) : 0,
    fromUsdCents: (cents: number) => (cents / 100) * exchangeRate,
  };
}
