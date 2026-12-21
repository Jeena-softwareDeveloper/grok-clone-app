import { Trans, useLingui } from "@lingui/react/macro";
import type { PlatformTokenRates } from "@rakazo/contracts";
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
import { formatMinorMoney } from "./format";

const tokens = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);

const usd = (micros: number) => (micros / 1_000_000).toString();

type Draft = {
  microsPerToken: string;
  computerSmallHourUsd: string;
  computerStandardHourUsd: string;
  computerLargeHourUsd: string;
  computerXlargeHourUsd: string;
  llmInputUsdPerMillion: string;
  llmOutputUsdPerMillion: string;
  voiceMultiplier: string;
  mediaMultiplier: string;
  searchMultiplier: string;
  razorpayFeePercent: string;
  usdToInr: string;
};

function toDraft(rate: PlatformTokenRates): Draft {
  return {
    microsPerToken: String(rate.microsPerToken),
    computerSmallHourUsd: usd(rate.computerSmallHourMicros),
    computerStandardHourUsd: usd(rate.computerStandardHourMicros),
    computerLargeHourUsd: usd(rate.computerLargeHourMicros),
    computerXlargeHourUsd: usd(rate.computerXlargeHourMicros),
    llmInputUsdPerMillion:
      rate.llmInputMicrosPerMillion === null ? "" : usd(rate.llmInputMicrosPerMillion),
    llmOutputUsdPerMillion:
      rate.llmOutputMicrosPerMillion === null ? "" : usd(rate.llmOutputMicrosPerMillion),
    voiceMultiplier: String(rate.voiceMultiplier),
    mediaMultiplier: String(rate.mediaMultiplier),
    searchMultiplier: String(rate.searchMultiplier),
    razorpayFeePercent: String(rate.razorpayFeePercent),
    usdToInr: String(rate.usdToInr),
  };
}

function micros(value: string) {
  return Math.max(0, Math.round((Number(value) || 0) * 1_000_000));
}

function fromDraft(draft: Draft): PlatformTokenRates {
  const optional = (value: string) => (value.trim() === "" ? null : micros(value));
  return {
    microsPerToken: Math.max(1, Math.round(Number(draft.microsPerToken) || 1)),
    computerSmallHourMicros: micros(draft.computerSmallHourUsd),
    computerStandardHourMicros: micros(draft.computerStandardHourUsd),
    computerLargeHourMicros: micros(draft.computerLargeHourUsd),
    computerXlargeHourMicros: micros(draft.computerXlargeHourUsd),
    llmInputMicrosPerMillion: optional(draft.llmInputUsdPerMillion),
    llmOutputMicrosPerMillion: optional(draft.llmOutputUsdPerMillion),
    voiceMultiplier: Math.max(0, Number(draft.voiceMultiplier) || 0),
    mediaMultiplier: Math.max(0, Number(draft.mediaMultiplier) || 0),
    searchMultiplier: Math.max(0, Number(draft.searchMultiplier) || 0),
    razorpayFeePercent: Math.min(100, Math.max(0, Number(draft.razorpayFeePercent) || 0)),
    usdToInr: Math.max(0.01, Number(draft.usdToInr) || 85),
  };
}

function NumberField({
  id,
  label,
  value,
  onChange,
  step = "0.01",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  step?: string;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        size="sm"
        type="number"
        min="0"
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

export function AdminTokenRates() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const ratesQuery = queries.admin.tokenRates?.get;
  const { data, isLoading, error } = useQuery({
    ...(ratesQuery
      ? ratesQuery.queryOptions()
      : { queryKey: ["admin", "tokenRates", "unavailable"], queryFn: async () => null }),
    enabled: Boolean(ratesQuery),
  });
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => {
    if (data) setDraft(toDraft(data));
  }, [data]);

  const save = useSave<PlatformTokenRates>({
    save: async (payload, rpc) => rpc.admin.tokenRates.update(payload),
    failed: t`Could not save token rates.`,
    onSaved: async () => {
      toast.success(t`Token rates saved`);
      await queryClient.invalidateQueries({ queryKey: queries.admin.tokenRates.get.queryKey() });
    },
  });

  const preview = draft ? fromDraft(draft) : null;
  const perToken = preview?.microsPerToken ?? 1000;
  const set = (key: keyof Draft) => (value: string) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));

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
        ) : draft && preview ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              save.run(preview);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField
                id="token-value"
                label={t`Cost of 1 platform token (micro-dollars)`}
                value={draft.microsPerToken}
                onChange={set("microsPerToken")}
                step="1"
              />
              <NumberField
                id="usd-inr"
                label={t`Rupees per US dollar`}
                value={draft.usdToInr}
                onChange={set("usdToInr")}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField
                id="computer-small"
                label={t`Small computer, cost per hour ($)`}
                value={draft.computerSmallHourUsd}
                onChange={set("computerSmallHourUsd")}
              />
              <NumberField
                id="computer-standard"
                label={t`Standard computer, cost per hour ($)`}
                value={draft.computerStandardHourUsd}
                onChange={set("computerStandardHourUsd")}
              />
              <NumberField
                id="computer-large"
                label={t`Large computer, cost per hour ($)`}
                value={draft.computerLargeHourUsd}
                onChange={set("computerLargeHourUsd")}
              />
              <NumberField
                id="computer-xlarge"
                label={t`Extra large computer, cost per hour ($)`}
                value={draft.computerXlargeHourUsd}
                onChange={set("computerXlargeHourUsd")}
              />
              <NumberField
                id="llm-input"
                label={t`LLM input, cost per 1M tokens ($)`}
                value={draft.llmInputUsdPerMillion}
                onChange={set("llmInputUsdPerMillion")}
              />
              <NumberField
                id="llm-output"
                label={t`LLM output, cost per 1M tokens ($)`}
                value={draft.llmOutputUsdPerMillion}
                onChange={set("llmOutputUsdPerMillion")}
              />
              <NumberField
                id="voice-multiplier"
                label={t`Voice cost multiplier`}
                value={draft.voiceMultiplier}
                onChange={set("voiceMultiplier")}
              />
              <NumberField
                id="media-multiplier"
                label={t`Image and video cost multiplier`}
                value={draft.mediaMultiplier}
                onChange={set("mediaMultiplier")}
              />
              <NumberField
                id="search-multiplier"
                label={t`Search cost multiplier`}
                value={draft.searchMultiplier}
                onChange={set("searchMultiplier")}
              />
              <NumberField
                id="fee-percent"
                label={t`Razorpay fee (%)`}
                value={draft.razorpayFeePercent}
                onChange={set("razorpayFeePercent")}
              />
            </div>
            <dl className="grid gap-2 rounded-lg border border-slate-200 p-3 text-body-sm sm:grid-cols-2">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">
                  <Trans>1 hour on a standard computer</Trans>
                </dt>
                <dd className="tabular-nums">
                  {tokens(preview.computerStandardHourMicros / perToken)} <Trans>tokens</Trans>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">
                  <Trans>1 hour on a large computer</Trans>
                </dt>
                <dd className="tabular-nums">
                  {tokens(preview.computerLargeHourMicros / perToken)} <Trans>tokens</Trans>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">
                  <Trans>1M LLM input tokens</Trans>
                </dt>
                <dd className="tabular-nums">
                  {preview.llmInputMicrosPerMillion === null ? (
                    <Trans>Recorded model cost</Trans>
                  ) : (
                    <>
                      {tokens(preview.llmInputMicrosPerMillion / perToken)} <Trans>tokens</Trans>
                    </>
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">
                  <Trans>1M LLM output tokens</Trans>
                </dt>
                <dd className="tabular-nums">
                  {preview.llmOutputMicrosPerMillion === null ? (
                    <Trans>Recorded model cost</Trans>
                  ) : (
                    <>
                      {tokens(preview.llmOutputMicrosPerMillion / perToken)} <Trans>tokens</Trans>
                    </>
                  )}
                </dd>
              </div>
            </dl>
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
  const queries = useSpaceQueries();
  const ratesQuery = queries.admin.tokenRates?.get;
  const { data } = useQuery({
    ...(ratesQuery
      ? ratesQuery.queryOptions()
      : { queryKey: ["admin", "tokenRates", "unavailable"], queryFn: async () => null }),
    enabled: Boolean(ratesQuery),
  });
  if (!data) return null;
  const costUsd = (included * data.microsPerToken) / 1_000_000;
  const costMajor =
    currency.toLowerCase() === "inr"
      ? costUsd * data.usdToInr
      : currency.toLowerCase() === "usd"
        ? costUsd
        : costUsd;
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
