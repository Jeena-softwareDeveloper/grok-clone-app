import { Trans, useLingui } from "@lingui/react/macro";
import type { BillingStatus, ByokInterval, SaasPlanSummary } from "@rakazo/contracts";
import { TOP_UP_MIN_MINOR } from "@rakazo/contracts";
import { formatBillingAmount, formatBillingDate } from "@rakazo/i18n/billing";
import { Button, Field, FieldLabel, Input, SectionHeading } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { CheckoutPaymentPreference } from "../../lib/billing/in-page-checkout";
import { openBillingCheckout } from "../../lib/billing/in-page-checkout";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { SettingsCard } from "../settings/SettingsRows";
import { formatSaasPrice, PlanCheckoutStep } from "./PlanCheckoutStep";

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
  const creditsPlan = (plansRead.data ?? []).find((plan) => plan.kind === "credit_pack");
  const hasActiveSubscription =
    Boolean(status.hostedPlanId) || status.state === "active" || status.state === "trialing";
  const [amountMajor, setAmountMajor] = useState("3");
  const [configuring, setConfiguring] = useState<SaasPlanSummary | null>(null);
  const amountMinor = Math.round(Number(amountMajor) * 100);
  const quoteRead = useQuery({
    queryKey: [...queries.billing.status.queryKey(), "top-up", amountMinor],
    queryFn: () => client.billing.quoteTopUp({ amountMinor }),
    enabled: status.access && Number.isInteger(amountMinor) && amountMinor >= TOP_UP_MIN_MINOR,
  });
  const checkout = useSave({
    save: async (work: (rpc: RpcClient) => Promise<void>, rpc) => work(rpc),
    failed: t`Could not open billing`,
  });
  const payments = status.recentPayments ?? [];

  async function confirmCheckout(
    rpc: RpcClient,
    plan: SaasPlanSummary,
    details: {
      interval: ByokInterval;
      fullName: string;
      paymentMethod: CheckoutPaymentPreference;
    },
  ) {
    if (plan.kind === "credit_pack") {
      await openBillingCheckout(
        await rpc.billing.startTopUpCheckout({
          amountMinor,
          paymentMethod: details.paymentMethod,
        }),
        refresh,
        {
          customerName: details.fullName || undefined,
          paymentMethod: details.paymentMethod,
        },
      );
      return;
    }
    await openBillingCheckout(
      await rpc.billing.startPlanCheckout({
        planId: plan.id,
        interval: details.interval,
        paymentMethod: details.paymentMethod,
      }),
      refresh,
      {
        customerName: details.fullName || undefined,
        paymentMethod: details.paymentMethod,
      },
    );
  }

  function planIsCurrent(plan: SaasPlanSummary) {
    if (status.hostedPlanId) return status.hostedPlanId === plan.id;
    return (
      (status.state === "active" || status.state === "trialing") &&
      plans.length === 1 &&
      plans[0]?.id === plan.id
    );
  }

  if (configuring) {
    return (
      <PlanCheckoutStep
        plan={configuring}
        initialInterval="month"
        canManage={status.canManage}
        pending={checkout.pending}
        onBack={() => setConfiguring(null)}
        onConfirm={(details) =>
          checkout.run(async (rpc) => {
            await confirmCheckout(rpc, configuring, details);
            setConfiguring(null);
          })
        }
      />
    );
  }

  return (
    <div data-testid="hosted-billing-settings" className="space-y-5">
      {plans.map((plan) => {
        const current = planIsCurrent(plan);
        return (
          <SettingsCard key={plan.id}>
            <SectionHeading variant="label">{plan.name}</SectionHeading>
            <p className="mt-2 text-display font-medium tabular-nums">
              {formatSaasPrice(plan.monthlyPriceMinor ?? 0, plan.currency, i18n.locale)}
              <span className="text-body-sm font-normal text-muted-foreground">
                <Trans> / month</Trans>
              </span>
            </p>
            {plan.description ? (
              <p className="mt-2 text-body-sm text-muted-foreground">{plan.description}</p>
            ) : null}
            {current ? (
              <p className="mt-4 text-body-sm text-muted-foreground">
                <Trans>Active</Trans>
              </p>
            ) : status.canManage ? (
              <Button
                className="mt-4"
                disabled={checkout.pending}
                onClick={() => setConfiguring(plan)}
              >
                <Trans>Subscribe</Trans>
              </Button>
            ) : null}
          </SettingsCard>
        );
      })}
      {status.canManage && status.access && creditsPlan ? (
        <SettingsCard>
          <SectionHeading variant="label">{creditsPlan.name}</SectionHeading>
          <Field className="mt-4">
            <FieldLabel htmlFor="top-up-amount">
              <Trans>Amount</Trans>
            </FieldLabel>
            <Input
              id="top-up-amount"
              size="sm"
              type="number"
              min="1"
              step="0.01"
              value={amountMajor}
              onChange={(event) => setAmountMajor(event.target.value)}
            />
          </Field>
          <Button
            className="mt-4"
            disabled={
              checkout.pending ||
              !quoteRead.data ||
              quoteRead.data.tokens <= 0 ||
              !hasActiveSubscription
            }
            onClick={() =>
              setConfiguring({
                ...creditsPlan,
                monthlyPriceMinor: amountMinor,
              })
            }
          >
            <Trans>Add credits</Trans>
          </Button>
        </SettingsCard>
      ) : null}
      {payments.length ? (
        <SettingsCard data-testid="hosted-billing-payments">
          <SectionHeading variant="label">
            <Trans>Payments</Trans>
          </SectionHeading>
          <ul className="mt-3 divide-y divide-border">
            {payments.map((payment) => (
              <li key={payment.id} className="flex items-baseline justify-between gap-4 py-2">
                <div className="min-w-0">
                  <p className="truncate text-body-sm text-foreground">
                    {payment.planName ?? t`Extra credits`}
                  </p>
                  <p className="truncate text-label text-muted-foreground">
                    {formatBillingDate(payment.createdAt, i18n.locale)}
                  </p>
                  <p className="truncate text-label text-muted-foreground">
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
