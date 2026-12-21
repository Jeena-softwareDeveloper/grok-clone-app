import { Trans, useLingui } from "@lingui/react/macro";
import type {
  AdminTokenRatesView,
  PlatformTokenRates,
  ProviderServiceView,
} from "@rakazo/contracts";
import {
  currencyToMicros,
  microsToCurrency,
  usdToCurrencyRate,
  withPlatformFee,
} from "@rakazo/contracts";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  FieldLabel,
  Input,
  Spinner,
  toast,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Notice } from "../../components/Notice";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { formatMinorMoney, formatShortDate } from "./format";

const tokens = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);

function formatMoney(amount: number, currency: string) {
  const code = currency.toUpperCase();
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: amount !== 0 && Math.abs(amount) < 0.01 ? 6 : 4,
    }).format(amount);
  } catch {
    return `${amount.toFixed(4)} ${code}`;
  }
}

function useTokenRates() {
  const queries = useSpaceQueries();
  const ratesQuery = queries.admin.tokenRates?.get;
  return useQuery({
    ...(ratesQuery
      ? ratesQuery.queryOptions()
      : { queryKey: ["admin", "tokenRates", "unavailable"], queryFn: async () => null }),
    enabled: Boolean(ratesQuery),
  });
}

export function AdminTokenRates() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useTokenRates();
  const [fee, setFee] = useState("0");
  const [tokenValue, setTokenValue] = useState("");
  const [manual, setManual] = useState<Record<string, string>>({});
  const [exchangeDraft, setExchangeDraft] = useState<string | null>(null);

  const currency = (data?.billingCurrency ?? "inr").toLowerCase();
  const savedExchangeRate = data ? (data.exchangeRate ?? usdToCurrencyRate(currency, data)) : 1;
  const exchangeRate =
    exchangeDraft !== null && Number(exchangeDraft) > 0 ? Number(exchangeDraft) : savedExchangeRate;

  useEffect(() => {
    if (!data) return;
    setFee(String(data.platformFeePercent ?? 0));
    setExchangeDraft(null);
    setTokenValue(
      String(Number(microsToCurrency(data.microsPerToken, savedExchangeRate).toPrecision(12))),
    );
    setManual(
      Object.fromEntries(
        Object.entries(data.manualPrices ?? {}).map(([key, micros]) => [
          key,
          String(Number(microsToCurrency(micros, savedExchangeRate).toPrecision(12))),
        ]),
      ),
    );
  }, [data, savedExchangeRate]);

  // A new exchange rate changes how stored dollar costs are shown, and leaves those costs unchanged.
  const changeExchangeRate = (value: string) => {
    const next = Number(value) > 0 ? Number(value) : savedExchangeRate;
    const rescale = (text: string) =>
      text.trim() === ""
        ? text
        : String(
            Number(
              microsToCurrency(currencyToMicros(Number(text) || 0, exchangeRate), next).toPrecision(
                12,
              ),
            ),
          );
    setTokenValue(rescale);
    setManual((current) =>
      Object.fromEntries(Object.entries(current).map(([key, text]) => [key, rescale(text)])),
    );
    setExchangeDraft(value);
  };

  const save = useSave<PlatformTokenRates>({
    save: async (payload, rpc) => rpc.admin.tokenRates.update(payload),
    failed: t`Could not save token rates.`,
    onSaved: async () => {
      toast.success(t`Token rates saved`);
      await queryClient.invalidateQueries({ queryKey: queries.admin.tokenRates.get.queryKey() });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
  });

  const currencyCode = currency.toUpperCase();
  const feePercent = Math.min(1000, Math.max(0, Number(fee) || 0));
  const enteredTokenMicros = currencyToMicros(Number(tokenValue) || 0, exchangeRate);
  const microsPerToken =
    enteredTokenMicros > 0 ? enteredTokenMicros : (data?.microsPerToken ?? 1000);

  const submit = (source: AdminTokenRatesView) => {
    const {
      effectiveFrom: _from,
      preview: _preview,
      billingCurrency: _currency,
      exchangeRate: _rate,
      services: _services,
      ...stored
    } = source;
    const manualPrices = { ...(source.manualPrices ?? {}) };
    for (const [key, value] of Object.entries(manual)) {
      if (value.trim() === "") delete manualPrices[key];
      else manualPrices[key] = Math.max(0, currencyToMicros(Number(value) || 0, exchangeRate));
    }
    const usdExchangeRates = { ...(source.usdExchangeRates ?? {}) };
    if (currency !== "usd" && currency !== "inr") usdExchangeRates[currency] = exchangeRate;
    save.run({
      ...stored,
      microsPerToken,
      platformFeePercent: feePercent,
      manualPrices,
      usdToInr: currency === "inr" ? exchangeRate : source.usdToInr,
      usdExchangeRates,
    });
  };

  const priceText = (service: ProviderServiceView) => {
    if (
      service.category === "voice" ||
      service.category === "media" ||
      service.category === "search"
    )
      return t`Recorded usage cost`;
    if (service.price === null) return t`Price unavailable`;
    return `${formatMoney(service.price, currency)} / ${service.unit}`;
  };

  const tokenText = (service: ProviderServiceView) => {
    const draftManual = manual[service.key];
    const unavailable = service.price === null || service.manual;
    const amount =
      unavailable && draftManual !== undefined && draftManual.trim() !== ""
        ? Number(draftManual)
        : service.price;
    if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
    if (
      service.category === "voice" ||
      service.category === "media" ||
      service.category === "search"
    )
      return "—";
    const charged = withPlatformFee(currencyToMicros(amount, exchangeRate), feePercent);
    return `${tokens(charged / microsPerToken)} ${t`tokens`}`;
  };

  const services = data?.services ?? [];

  return (
    <Card size="sm" className="rounded-lg border-slate-200 bg-white text-slate-900 shadow-xs">
      <CardHeader className="rounded-t-lg">
        <CardTitle>
          <Trans>Token rates</Trans>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Spinner />
        ) : error ? (
          <Notice tone="error">{errorText(error, t`Could not load token rates.`)}</Notice>
        ) : data ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              submit(data);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="platform-fee">
                  <Trans>Platform fee (%)</Trans>
                </FieldLabel>
                <Input
                  id="platform-fee"
                  size="sm"
                  type="number"
                  min="0"
                  step="any"
                  value={fee}
                  onChange={(event) => setFee(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="token-value">
                  <Trans>Value of 1 platform token ({currencyCode})</Trans>
                </FieldLabel>
                <Input
                  id="token-value"
                  size="sm"
                  type="number"
                  min="0"
                  step="any"
                  value={tokenValue}
                  onChange={(event) => setTokenValue(event.target.value)}
                />
              </Field>
            </div>
            {currency === "usd" ? null : (
              <Field>
                <FieldLabel htmlFor="usd-exchange">
                  <Trans>{currencyCode} per US dollar</Trans>
                </FieldLabel>
                <Input
                  id="usd-exchange"
                  size="sm"
                  type="number"
                  min="0"
                  step="any"
                  value={exchangeDraft ?? String(savedExchangeRate)}
                  onChange={(event) => changeExchangeRate(event.target.value)}
                />
              </Field>
            )}

            {services.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">
                <Trans>No connected services yet. Add them in Credentials.</Trans>
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-body-sm">
                  <thead className="text-muted-foreground">
                    <tr className="border-b border-slate-200 text-left">
                      <th className="px-3 py-2 font-medium">
                        <Trans>Connected service</Trans>
                      </th>
                      <th className="px-3 py-2 font-medium">
                        <Trans>Provider price</Trans>
                      </th>
                      <th className="px-3 py-2 font-medium">
                        <Trans>Platform tokens</Trans>
                      </th>
                      <th className="px-3 py-2 font-medium">
                        <Trans>Source</Trans>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {services.map((service) => {
                      const recorded =
                        service.category === "voice" ||
                        service.category === "media" ||
                        service.category === "search";
                      const canEnter = !recorded && (service.price === null || service.manual);
                      return (
                        <tr key={service.key} className="border-b border-slate-100 last:border-0">
                          <td className="px-3 py-2">
                            <div className="font-medium">{service.name}</div>
                            <div className="text-body-xs text-muted-foreground">{service.unit}</div>
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            {canEnter ? (
                              <Input
                                size="sm"
                                type="number"
                                min="0"
                                step="any"
                                aria-label={t`${service.name}, price per ${service.unit} (${currencyCode})`}
                                placeholder={t`Price unavailable`}
                                value={manual[service.key] ?? ""}
                                onChange={(event) =>
                                  setManual((current) => ({
                                    ...current,
                                    [service.key]: event.target.value,
                                  }))
                                }
                              />
                            ) : (
                              priceText(service)
                            )}
                          </td>
                          <td className="px-3 py-2 tabular-nums">{tokenText(service)}</td>
                          <td className="px-3 py-2 text-body-xs text-muted-foreground">
                            {service.source ?? "—"}
                            {service.checkedAt ? ` · ${formatShortDate(service.checkedAt)}` : ""}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Button
              type="submit"
              size="sm"
              className="rounded-lg bg-orange-600 text-white hover:bg-orange-700"
              disabled={save.pending}
            >
              <Trans>Save token rates</Trans>
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function PlanMarginPreview({
  priceMinor,
  currency,
  tokens: included,
}: {
  priceMinor: number;
  currency: string;
  tokens: number;
}) {
  const { data } = useTokenRates();
  if (!data) return null;
  const chargedUsd = (included * data.microsPerToken) / 1_000_000;
  const feeFactor = withPlatformFee(1, data.platformFeePercent);
  const providerUsd = chargedUsd / feeFactor;
  const costMajor = providerUsd * usdToCurrencyRate(currency, data);
  const costMinor = Math.round(costMajor * 100);
  const feeMinor = Math.round((priceMinor * data.razorpayFeePercent) / 100);
  const margin = priceMinor - feeMinor - costMinor;
  return (
    <dl className="grid gap-1 rounded-lg border border-slate-200 p-3 text-body-sm">
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">
          <Trans>Maximum service cost of included tokens</Trans>
        </dt>
        <dd className="tabular-nums">{formatMinorMoney(costMinor, currency)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">
          <Trans>Payment fee</Trans>
        </dt>
        <dd className="tabular-nums">{formatMinorMoney(feeMinor, currency)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">
          <Trans>Estimated margin</Trans>
        </dt>
        <dd className="tabular-nums">{formatMinorMoney(margin, currency)}</dd>
      </div>
    </dl>
  );
}

export function AdminRevenueSplit() {
  const queries = useSpaceQueries();
  const splitQuery = queries.admin.revenue?.split;
  const { data, isLoading, error } = useQuery({
    ...(splitQuery
      ? splitQuery.queryOptions({ input: { days: 30 } })
      : { queryKey: ["admin", "revenue", "unavailable"], queryFn: async () => null }),
    enabled: Boolean(splitQuery),
  });
  const { t } = useLingui();
  if (isLoading) return <Spinner />;
  if (error)
    return <Notice tone="error">{errorText(error, t`Could not load revenue split.`)}</Notice>;
  if (!data) return null;
  const money = (minor: number) => formatMinorMoney(Math.round(minor), data.currency);
  const rows = [
    { label: t`Collected`, value: data.collectedMinor },
    { label: t`Refunded`, value: data.refundedMinor },
    { label: t`Net revenue`, value: data.netRevenueMinor },
    { label: t`Payment fees`, value: data.paymentFeesMinor },
    { label: t`LLM`, value: data.serviceCostsMinor.llm },
    { label: t`Cloud computer`, value: data.serviceCostsMinor.computer },
    { label: t`Voice`, value: data.serviceCostsMinor.voice },
    { label: t`Image and video`, value: data.serviceCostsMinor.media },
    { label: t`Integrations`, value: data.serviceCostsMinor.integrations ?? 0 },
    { label: t`Platform fee`, value: data.platformFeeMinor ?? 0 },
    { label: t`Margin`, value: data.marginMinor },
  ];
  return (
    <Card size="sm" className="rounded-lg border-slate-200 bg-white text-slate-900 shadow-xs">
      <CardHeader>
        <CardTitle>
          <Trans>Revenue split, last 30 days</Trans>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-2 sm:grid-cols-3">
          {rows.map((row) => (
            <div key={row.label} className="rounded-lg border border-slate-200 px-3 py-2">
              <dt className="text-body-xs text-muted-foreground">{row.label}</dt>
              <dd className="font-medium tabular-nums">{money(row.value)}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
