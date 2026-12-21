import { Trans, useLingui } from "@lingui/react/macro";
import type { AdminConfig, AdminConfigUpdate } from "@rakazo/contracts";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  FieldLabel,
  FormActions,
  Input,
  OptionSelect,
  Spinner,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Notice } from "../../components/Notice";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { AdminLayout } from "./AdminShellPage";
import { AdminTokenRates } from "./AdminTokenRates";
import { useAdminBillingCurrency } from "./billing-currency";

export function AdminConfigPage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();

  const { data, isLoading, error } = useQuery(queries.admin.config.get.queryOptions());

  const [saasMode, setSaasMode] = useState<"byok" | "hosted_only">("hosted_only");
  const [freeTierEnabled, setFreeTierEnabled] = useState(false);
  const [starterCreditAmount, setStarterCreditAmount] = useState<string | null>(null);
  const billing = useAdminBillingCurrency();
  const starterCreditValue =
    starterCreditAmount ??
    (data && billing.loaded
      ? String(Number(billing.fromUsdCents(data.starterCreditCents).toFixed(2)))
      : "");
  const [starterRefreshMonthly, setStarterRefreshMonthly] = useState(false);
  const [billingProvider, setBillingProvider] = useState<string>("none");
  const [billingCurrency, setBillingCurrency] = useState("inr");
  const [defaultModelProvider, setDefaultModelProvider] = useState("");
  const [defaultModelId, setDefaultModelId] = useState("");

  useEffect(() => {
    if (!data) return;
    setSaasMode(data.saasMode);
    setFreeTierEnabled(data.freeTierEnabled);
    setStarterCreditAmount(null);
    setStarterRefreshMonthly(data.starterRefreshMonthly);
    setBillingProvider(data.billingProvider ?? "none");
    setBillingCurrency(data.billingCurrency);
    setDefaultModelProvider(data.defaultModelProvider ?? "");
    setDefaultModelId(data.defaultModelId ?? "");
  }, [data]);

  const saveConfig = useSave<AdminConfigUpdate, AdminConfig>({
    save: async (payload, rpc) => rpc.admin.config.update(payload),
    failed: t`Could not update configuration.`,
    onSaved: async () => {
      toast.success(t`Configuration saved`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.admin.config.get.queryKey() }),
        queryClient.invalidateQueries({ queryKey: queries.admin.dashboard.summary.queryKey() }),
        queryClient.invalidateQueries({ queryKey: queries.me.queryKey() }),
        queryClient.invalidateQueries({ queryKey: ["admin"] }),
      ]);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveConfig.run({
      saasMode,
      freeTierEnabled,
      starterCreditCents: Math.max(
        0,
        starterCreditAmount === null && data
          ? data.starterCreditCents
          : billing.toUsdCents(Number(starterCreditValue) || 0),
      ),
      starterRefreshMonthly,
      billingProvider: billingProvider === "none" ? null : billingProvider,
      billingCurrency,
      defaultModelProvider: defaultModelProvider.trim() || null,
      defaultModelId: defaultModelId.trim() || null,
    });
  };

  return (
    <AdminLayout title={<Trans>Platform configuration</Trans>}>
      {isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : error ? (
        <Notice tone="error">{errorText(error, t`Could not load configuration.`)}</Notice>
      ) : !data ? null : (
        <form onSubmit={handleSubmit} className="max-w-2xl space-y-6">
          <Card size="sm" className="rounded-lg border-slate-200 bg-white text-slate-900 shadow-xs">
            <CardHeader className="rounded-t-lg">
              <CardTitle>
                <Trans>Customer workspace mode</Trans>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ToggleGroup
                variant="segmented"
                spacing={1}
                size="sm"
                className="grid grid-cols-2"
                value={[saasMode]}
                onValueChange={(next) => {
                  const chosen = next[0] as "byok" | "hosted_only" | undefined;
                  if (chosen) setSaasMode(chosen);
                }}
              >
                <ToggleGroupItem value="hosted_only">
                  <Trans>Hosted SaaS (No user keys)</Trans>
                </ToggleGroupItem>
                <ToggleGroupItem value="byok">
                  <Trans>Bring your own key</Trans>
                </ToggleGroupItem>
              </ToggleGroup>
              <p className="text-body-xs text-muted-foreground">
                <Trans>
                  In Hosted SaaS mode, users log in with instant access to pooled platform models
                  and never see API key setup screens.
                </Trans>
              </p>
            </CardContent>
          </Card>

          <Card size="sm" className="rounded-lg border-slate-200 bg-white text-slate-900 shadow-xs">
            <CardHeader className="rounded-t-lg">
              <CardTitle>
                <Trans>Optional free starter tier</Trans>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field orientation="horizontal" className="items-center justify-between gap-4">
                <FieldLabel htmlFor="cfg-free-tier" className="flex-col items-start gap-0.5">
                  <span className="text-body-sm font-medium">
                    <Trans>Enable free starter plan on signup</Trans>
                  </span>
                  <span className="text-body-xs font-normal text-muted-foreground">
                    <Trans>
                      Off by default: new accounts pick a paid plan immediately unless you toggle
                      starter credits on.
                    </Trans>
                  </span>
                </FieldLabel>
                <Switch
                  id="cfg-free-tier"
                  checked={freeTierEnabled}
                  onCheckedChange={setFreeTierEnabled}
                />
              </Field>

              {freeTierEnabled ? (
                <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="starter-credits">
                      <Trans>Starter credit wallet ({billing.currency.toUpperCase()})</Trans>
                    </FieldLabel>
                    <Input
                      id="starter-credits"
                      size="sm"
                      type="number"
                      step="0.50"
                      value={starterCreditValue}
                      onChange={(e) => setStarterCreditAmount(e.target.value)}
                    />
                  </Field>
                  <Field
                    orientation="horizontal"
                    className="items-center justify-between gap-3 pt-4"
                  >
                    <FieldLabel htmlFor="cfg-starter-refresh">
                      <Trans>Refresh allowance monthly</Trans>
                    </FieldLabel>
                    <Switch
                      id="cfg-starter-refresh"
                      checked={starterRefreshMonthly}
                      onCheckedChange={setStarterRefreshMonthly}
                    />
                  </Field>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card size="sm" className="rounded-lg border-slate-200 bg-white text-slate-900 shadow-xs">
            <CardHeader className="rounded-t-lg">
              <CardTitle>
                <Trans>Payments & default model</Trans>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="cfg-billing-provider">
                    <Trans>Active payment gateway</Trans>
                  </FieldLabel>
                  <OptionSelect
                    id="cfg-billing-provider"
                    size="sm"
                    value={billingProvider}
                    onValueChange={setBillingProvider}
                    options={[
                      { value: "none", label: t`Server environment default` },
                      ...data.availableBillingProviders.map((p) => ({
                        value: p.id,
                        label: p.label,
                      })),
                    ]}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="cfg-currency">
                    <Trans>Display currency</Trans>
                  </FieldLabel>
                  <OptionSelect
                    id="cfg-currency"
                    size="sm"
                    value={billingCurrency}
                    onValueChange={setBillingCurrency}
                    options={[
                      { value: "inr", label: "INR (₹)" },
                      { value: "usd", label: "USD ($)" },
                      { value: "eur", label: "EUR (€)" },
                    ]}
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="cfg-model-provider">
                    <Trans>Default hosted provider</Trans>
                  </FieldLabel>
                  <Input
                    id="cfg-model-provider"
                    size="sm"
                    value={defaultModelProvider}
                    onChange={(e) => setDefaultModelProvider(e.target.value)}
                    placeholder={t`Automatic`}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="cfg-model-id">
                    <Trans>Default hosted model ID</Trans>
                  </FieldLabel>
                  <Input
                    id="cfg-model-id"
                    size="sm"
                    value={defaultModelId}
                    onChange={(e) => setDefaultModelId(e.target.value)}
                    placeholder={t`Automatic`}
                  />
                </Field>
              </div>
            </CardContent>
          </Card>

          <AdminTokenRates />

          <FormActions>
            <Button
              type="submit"
              size="sm"
              className="rounded-lg bg-orange-600 text-white hover:bg-orange-700"
              disabled={saveConfig.pending}
            >
              <Trans>Save configuration</Trans>
            </Button>
          </FormActions>
        </form>
      )}
    </AdminLayout>
  );
}
