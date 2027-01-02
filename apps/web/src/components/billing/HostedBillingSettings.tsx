import { Trans, useLingui } from "@lingui/react/macro";
import type { BillingStatus, SaasPlanSummary } from "@rakazo/contracts";
import { topUpPresetAmounts } from "@rakazo/contracts";
import { formatBillingAmount, formatBillingDate } from "@rakazo/i18n/billing";
import { Button, SectionHeading, Skeleton, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  openBillingCheckout,
  shouldShowUpiQr,
  staysOnDesktopUpiQr,
} from "../../lib/billing/in-page-checkout";
import { CardCheckoutUnavailableError } from "../../lib/billing/use-card-payment";
import { useUpiQrCheckout } from "../../lib/billing/use-upi-qr-checkout";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { SettingsCard, SettingsGroup, SettingsRow } from "../settings/SettingsRows";
import type { PlanCheckoutDetails } from "./PlanCheckoutStep";
import { formatSaasPrice, PlanCheckoutStep } from "./PlanCheckoutStep";
import { SubscriptionControls } from "./SubscriptionControls";

export function HostedBillingSettings({
  status,
  client,
  refresh,
}: {
  status: BillingStatus;
  client: RpcClient;
  refresh: () => Promise<void>;
}) {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const plansRead = useQuery({
    ...queries.billing.plans.queryOptions(),
    queryFn: () => client.billing.plans(),
  });
  const plans = (plansRead.data ?? []).filter((plan) => plan.kind === "subscription");
  const currentPlanListed = plans.some((plan) => plan.name === status.hostedPlanName);
  const creditsPlan = (plansRead.data ?? []).find((plan) => plan.kind === "credit_pack");
  const hasActiveSubscription = Boolean(status.hostedPlanId);
  const topUpCurrency = (creditsPlan?.currency ?? plans[0]?.currency ?? "inr").toLowerCase();
  const topUpPresets = topUpPresetAmounts(topUpCurrency);
  const [selectedTopUpMinor, setSelectedTopUpMinor] = useState<number | null>(null);
  const [configuring, setConfiguring] = useState<SaasPlanSummary | null>(null);
  const amountMinor =
    selectedTopUpMinor !== null && topUpPresets.includes(selectedTopUpMinor)
      ? selectedTopUpMinor
      : topUpPresets[0]!;
  const minTopUpFormatted = formatSaasPrice(topUpPresets[0]!, topUpCurrency, i18n.locale);
  const selectedTopUpFormatted = formatSaasPrice(amountMinor, topUpCurrency, i18n.locale);
  const topUpPlan: SaasPlanSummary = creditsPlan ?? {
    id: "credits",
    name: t`Add credits`,
    description: null,
    kind: "credit_pack",
    currency: topUpCurrency,
    monthlyPriceMinor: amountMinor,
    annualPriceMinor: null,
    includedCreditCents: 0,
    computerAllowanceCents: 0,
    computerSize: "standard",
    providerPlanMonthlyId: null,
    providerPlanAnnualId: null,
    features: [],
    sortOrder: 2,
    active: true,
    isDefaultStarter: false,
  };
  const quoteRead = useQuery({
    queryKey: [...queries.billing.status.queryKey(), "top-up", amountMinor],
    queryFn: () => client.billing.quoteTopUp({ amountMinor }),
    enabled: status.access && hasActiveSubscription,
  });
  const checkout = useSave({
    save: async (work: (rpc: RpcClient) => Promise<void>, rpc) => work(rpc),
    failed: t`Could not open billing`,
  });
  const payments = status.recentPayments ?? [];

  const qr = useUpiQrCheckout({
    status,
    client,
    onPaid: async () => {
      await refresh();
      setConfiguring(null);
    },
  });

  /** Returns true when the checkout step stays open: a UPI QR is on screen or a card can retry. */
  async function confirmCheckout(
    rpc: RpcClient,
    plan: SaasPlanSummary,
    details: PlanCheckoutDetails,
  ) {
    const result =
      plan.kind === "credit_pack"
        ? await rpc.billing.startTopUpCheckout({
            amountMinor,
            paymentMethod: details.paymentMethod,
          })
        : await rpc.billing.startPlanCheckout({
            planId: plan.id,
            interval: details.interval,
            paymentMethod: details.paymentMethod,
          });
    if (details.payByCard) {
      try {
        if (!(await details.payByCard(result))) return true;
      } catch (error) {
        if (!(error instanceof CardCheckoutUnavailableError)) throw error;
        await openBillingCheckout(result, refresh, { paymentMethod: "card" });
        return false;
      }
      toast.success(t`Payment received`);
      await refresh();
      return false;
    }
    // Desktop scans the QR. A phone opens checkout and picks the UPI app.
    if (shouldShowUpiQr(details.paymentMethod, result.checkout?.qrImageUrl)) {
      qr.begin(result);
      return true;
    }
    if (staysOnDesktopUpiQr(details.paymentMethod)) {
      toast.error(t`Could not create the UPI QR. Try again.`);
      return true;
    }
    await openBillingCheckout(result, refresh, { paymentMethod: details.paymentMethod });
    return false;
  }

  if (configuring) {
    return (
      <PlanCheckoutStep
        plan={configuring}
        initialInterval="month"
        canManage={status.canManage}
        pending={checkout.pending || qr.checking}
        qrImageUrl={qr.qrImageUrl}
        qrPayload={qr.qrPayload}
        qrNotice={qr.notice}
        onVerifyQr={() => void qr.verify()}
        onCancelQr={qr.cancel}
        onBack={() => {
          qr.cancel();
          setConfiguring(null);
        }}
        onConfirm={(details) =>
          checkout.run(async (rpc) => {
            if (!(await confirmCheckout(rpc, configuring, details))) setConfiguring(null);
          })
        }
      />
    );
  }

  return (
    <div data-testid="hosted-billing-settings" className="space-y-8">
      {!plansRead.isPending && status.access && status.hostedPlanName && !currentPlanListed ? (
        <SettingsGroup>
          <SettingsRow
            label={status.hostedPlanName}
            control={
              <span className="text-body-sm text-muted-foreground">
                <Trans>Active</Trans>
              </span>
            }
          />
        </SettingsGroup>
      ) : null}
      {plansRead.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : plans.length ? (
        <SettingsGroup>
          {plans.map((plan) => {
            const current = status.hostedPlanName
              ? plan.name === status.hostedPlanName
              : status.hostedPlanId === plan.id;
            const price = formatSaasPrice(plan.monthlyPriceMinor ?? 0, plan.currency, i18n.locale);
            return (
              <SettingsRow
                key={plan.id}
                label={
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span>{plan.name}</span>
                    <span className="text-body-sm font-normal tabular-nums text-muted-foreground">
                      {price}
                      <Trans> / month</Trans>
                    </span>
                  </span>
                }
                description={plan.description}
                control={
                  current ? (
                    <span className="text-body-sm text-muted-foreground">
                      <Trans>Active</Trans>
                    </span>
                  ) : status.canManage && !hasActiveSubscription ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={checkout.pending}
                      onClick={() => setConfiguring(plan)}
                    >
                      <Trans>Subscribe</Trans>
                    </Button>
                  ) : null
                }
              />
            );
          })}
        </SettingsGroup>
      ) : null}
      {hasActiveSubscription ? <SubscriptionControls status={status} refresh={refresh} /> : null}
      {status.canManage && status.access && (creditsPlan || hasActiveSubscription) ? (
        <SettingsCard>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <SectionHeading variant="label">{topUpPlan.name}</SectionHeading>
            <span className="text-label text-muted-foreground">
              {t`Minimum ${minTopUpFormatted}`}
            </span>
          </div>
          <div
            role="radiogroup"
            aria-label={topUpPlan.name}
            className="mt-3 flex flex-wrap items-center gap-2"
          >
            {topUpPresets.map((presetMinor) => {
              const selected = presetMinor === amountMinor;
              return (
                <Button
                  key={presetMinor}
                  type="button"
                  variant={selected ? "default" : "outline"}
                  size="sm"
                  aria-pressed={selected}
                  className="tabular-nums"
                  onClick={() => setSelectedTopUpMinor(presetMinor)}
                >
                  {formatSaasPrice(presetMinor, topUpCurrency, i18n.locale)}
                </Button>
              );
            })}
            <Button
              variant="secondary"
              size="sm"
              disabled={
                checkout.pending ||
                !quoteRead.data ||
                quoteRead.data.tokens <= 0 ||
                !hasActiveSubscription
              }
              onClick={() =>
                setConfiguring({
                  ...topUpPlan,
                  monthlyPriceMinor: amountMinor,
                })
              }
            >
              <span className="inline-flex items-baseline gap-2">
                <Trans>Add credits</Trans>
                <span className="tabular-nums">{selectedTopUpFormatted}</span>
              </span>
            </Button>
          </div>
        </SettingsCard>
      ) : null}
      {payments.length ? (
        <SettingsCard data-testid="hosted-billing-payments">
          <SectionHeading variant="label">
            <Trans>Payments</Trans>
          </SectionHeading>
          <ul className="mt-3 divide-y divide-border">
            {payments.map((payment) => (
              <li key={payment.id} className="flex items-baseline justify-between gap-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-body-sm text-foreground">
                    {payment.planName ?? t`Extra credits`}
                  </p>
                  <p className="truncate text-label text-muted-foreground">
                    <span className="inline-flex items-baseline gap-2">
                      <span>{formatBillingDate(payment.createdAt, i18n.locale)}</span>
                      <span>
                        {payment.status === "captured" ? (
                          <Trans>Paid</Trans>
                        ) : payment.status === "partially_refunded" ? (
                          <Trans>Partially refunded</Trans>
                        ) : payment.status === "refunded" ? (
                          <Trans>Refunded</Trans>
                        ) : payment.status === "pending" ? (
                          <Trans>Pending</Trans>
                        ) : payment.status === "failed" ? (
                          <Trans>Failed</Trans>
                        ) : (
                          payment.status
                        )}
                      </span>
                    </span>
                  </p>
                </div>
                <span className="shrink-0 text-body-sm tabular-nums text-foreground">
                  {formatBillingAmount(payment.amountMinor, payment.currency, i18n.locale)}
                </span>
              </li>
            ))}
          </ul>
        </SettingsCard>
      ) : null}
    </div>
  );
}
