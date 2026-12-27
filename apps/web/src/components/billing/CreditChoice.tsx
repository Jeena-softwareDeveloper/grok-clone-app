import { Trans, useLingui } from "@lingui/react/macro";
import type { BillingStatus, ByokInterval, ByokTier, SaasPlanSummary } from "@rakazo/contracts";
import { billingPortalOffered, SELF_HOST_URL } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import {
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  SectionHeading,
  toast,
} from "@rakazo/ui-web";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { paymentReturnPath } from "../../lib/auth/app-link";
import { useSignOut } from "../../lib/auth/sign-out";
import type { CheckoutPaymentPreference } from "../../lib/billing/in-page-checkout";
import {
  openBillingCheckout,
  shouldShowUpiQr,
  staysOnDesktopUpiQr,
} from "../../lib/billing/in-page-checkout";
import { desktopBridge } from "../../lib/platform/desktop";
import type { RpcClient } from "../../lib/query/rpc";
import { rpc } from "../../lib/query/rpc";
import { AccountMenu } from "../account/AccountMenu";
import { InfoTooltip } from "../InfoTooltip";
import { formatSaasPrice, PlanCheckoutStep } from "./PlanCheckoutStep";
import { ByokIntervalToggle } from "./PlanControls";

/** A checked line on a plan, with more about it behind an info button when it needs it. */
type PlanFeature = string | { text: string; info: { label: string; text: string } };

/** One plan to choose: its name, price, what it includes and the button that picks it. */
function PlanCard({
  title,
  titleAction,
  price,
  detail,
  features,
  action,
  highlighted = false,
}: {
  title: ReactNode;
  /** Beside the title, in a row as tall as a segmented toggle so cards side by side line up. */
  titleAction?: ReactNode;
  price: ReactNode;
  detail?: ReactNode;
  features: PlanFeature[];
  action: ReactNode;
  highlighted?: boolean;
}) {
  return (
    <Card className={highlighted ? "ring-2 ring-primary" : undefined}>
      <CardHeader className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <SectionHeading as="h2" variant="heading">
          {title}
        </SectionHeading>
        {titleAction}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {price}
        {detail ? <p className="text-body text-muted-foreground">{detail}</p> : null}
        <ul className="space-y-3 text-body">
          {features.map((feature) => {
            const text = typeof feature === "string" ? feature : feature.text;
            return (
              <li key={text} className="flex gap-2">
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span>{text}</span>
                {typeof feature === "string" ? null : (
                  <InfoTooltip label={feature.info.label}>{feature.info.text}</InfoTooltip>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
      <CardFooter className="border-t-0 bg-transparent">{action}</CardFooter>
    </Card>
  );
}

export function CreditChoice({
  status,
  client,
  dismissible = false,
  initialInterval = "year",
}: {
  status: BillingStatus;
  client: RpcClient;
  dismissible?: boolean;
  initialTier?: ByokTier;
  initialInterval?: ByokInterval;
}) {
  const { t, i18n } = useLingui();
  const [chosenInterval, setByokInterval] = useState(initialInterval);
  const [saasPlans, setSaasPlans] = useState<SaasPlanSummary[] | null>(null);
  const [configuringPlan, setConfiguringPlan] = useState<SaasPlanSummary | null>(null);
  const [qrCheckout, setQrCheckout] = useState<{
    qrImageUrl: string;
    result: Awaited<ReturnType<NonNullable<RpcClient["billing"]["startPlanCheckout"]>>>;
    paymentMethod: CheckoutPaymentPreference;
    customerName: string;
    beforeBalanceUsd: number;
  } | null>(null);
  const [qrNotice, setQrNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { logOut, signingOut } = useSignOut("/sign-in", toast.error);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    if (typeof client.billing?.plans === "function") {
      void bestEffort(
        "load hosted billing plans",
        Promise.resolve(client.billing.plans(undefined, { signal })).then((plans) => {
          if (!signal.aborted) setSaasPlans(Array.isArray(plans) ? plans : []);
        }),
      );
    } else setSaasPlans([]);
    return () => controller.abort();
  }, [client]);
  useEffect(() => {
    if (dismissible) return;
    void bestEffort(
      "report the plans screen",
      Promise.resolve().then(() =>
        rpc.analytics.screen({
          screen: "plans",
          surface: desktopBridge() ? "desktop" : "web",
        }),
      ),
    );
  }, [dismissible]);

  function go(url: string) {
    if (!closed.current) window.location.assign(url);
  }
  async function afterPaid() {
    const next = await client.billing.refresh();
    if (next.access || (next.balanceUsd ?? 0) > (status.balanceUsd ?? 0) + 0.0001)
      go(paymentReturnPath());
  }
  async function verifyQrPayment(silent = false) {
    if (!qrCheckout || typeof client.billing.refresh !== "function") return;
    if (!silent) {
      setPending(true);
      setQrNotice(null);
    }
    try {
      const next = await client.billing.refresh();
      const funded = next.access || (next.balanceUsd ?? 0) > qrCheckout.beforeBalanceUsd + 0.0001;
      if (funded) {
        go(paymentReturnPath());
        return;
      }
      if (!silent) {
        setQrNotice(t`Waiting for UPI confirmation. If you just paid, tap verify again.`);
      }
    } catch {
      if (!silent) setQrNotice(t`Could not check payment status yet. Please try again.`);
    } finally {
      if (!silent) setPending(false);
    }
  }
  useEffect(() => {
    if (!qrCheckout) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") void verifyQrPayment(true);
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  });
  async function confirmConfiguredPlan(
    plan: SaasPlanSummary,
    details: {
      interval: ByokInterval;
      fullName: string;
      paymentMethod: CheckoutPaymentPreference;
    },
  ) {
    if (typeof client.billing.startPlanCheckout !== "function") return;
    setPending(true);
    setQrNotice(null);
    try {
      const result = await client.billing.startPlanCheckout({
        planId: plan.id,
        interval: plan.kind === "credit_pack" ? "month" : details.interval,
        paymentMethod: details.paymentMethod,
      });
      const qrImageUrl = result.checkout?.qrImageUrl;
      if (qrImageUrl && shouldShowUpiQr(details.paymentMethod, qrImageUrl)) {
        setQrCheckout({
          qrImageUrl,
          result,
          paymentMethod: details.paymentMethod,
          customerName: details.fullName,
          beforeBalanceUsd: status.balanceUsd ?? 0,
        });
        return;
      }
      if (staysOnDesktopUpiQr(details.paymentMethod)) {
        toast.error(t`Could not create the UPI QR. Try again.`);
        return;
      }
      await openBillingCheckout(result, afterPaid, {
        customerName: details.fullName || undefined,
        paymentMethod: details.paymentMethod,
      });
    } catch {
      toast.error(t`Could not open billing`);
    } finally {
      setPending(false);
    }
  }
  async function openPortal() {
    setPending(true);
    try {
      go((await client.billing.portal()).url);
    } catch {
      toast.error(t`Could not open billing`);
    } finally {
      setPending(false);
    }
  }

  const plans = saasPlans ?? [];
  if (configuringPlan) {
    return (
      <div data-testid="billing-paywall" className="min-h-dvh bg-background py-6">
        {dismissible ? null : (
          <div className="mx-auto max-w-5xl px-6">
            <AccountMenu
              disabled={pending}
              signingOut={signingOut}
              onLogOut={() => void logOut()}
            />
          </div>
        )}
        <PlanCheckoutStep
          plan={configuringPlan}
          initialInterval={
            configuringPlan.kind === "subscription" && configuringPlan.annualPriceMinor
              ? chosenInterval
              : "month"
          }
          canManage={status.canManage}
          pending={pending}
          qrImageUrl={qrCheckout?.qrImageUrl}
          qrNotice={qrNotice}
          onVerifyQr={() => void verifyQrPayment(false)}
          onCancelQr={() => {
            setQrCheckout(null);
            setQrNotice(null);
          }}
          onFallbackCheckout={() => {
            if (!qrCheckout) return;
            const current = qrCheckout;
            setPending(true);
            void openBillingCheckout(current.result, afterPaid, {
              customerName: current.customerName || undefined,
              paymentMethod: "all",
            }).finally(() => setPending(false));
          }}
          onBack={() => {
            setQrCheckout(null);
            setQrNotice(null);
            setConfiguringPlan(null);
          }}
          onConfirm={(details) => void confirmConfiguredPlan(configuringPlan, details)}
        />
      </div>
    );
  }
  return (
    <div
      data-testid="billing-paywall"
      className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-8 px-6 py-12"
    >
      {dismissible ? null : (
        <AccountMenu disabled={pending} signingOut={signingOut} onLogOut={() => void logOut()} />
      )}
      <div className="flex flex-col gap-2">
        <h1 className="text-heading1 font-medium">
          <Trans>Choose how to use Jeenora Desk</Trans>
        </h1>
        {status.freePeriodEnded ? (
          <p className="text-body text-muted-foreground">
            <Trans>
              Thanks for being an early user. Running Jeenora Desk in the cloud has real costs, so
              it's now paid. It's still free if you{" "}
              <a
                className="whitespace-nowrap underline underline-offset-4 hover:text-foreground"
                href={SELF_HOST_URL}
                target="_blank"
                rel="noreferrer"
              >
                self-host
              </a>
              .
            </Trans>
          </p>
        ) : null}
      </div>
      {saasPlans === null ? null : plans.length === 0 ? (
        <p className="text-body text-muted-foreground">
          <Trans>No plans are available right now.</Trans>
        </p>
      ) : (
        <div
          className={plans.length >= 3 ? "grid gap-4 md:grid-cols-3" : "grid gap-4 md:grid-cols-2"}
        >
          {plans.map((plan, idx) => {
            const interval =
              plan.kind === "subscription" && plan.annualPriceMinor ? chosenInterval : "month";
            const priceMinor =
              plan.kind === "credit_pack"
                ? (plan.monthlyPriceMinor ?? 0)
                : interval === "year" && plan.annualPriceMinor
                  ? plan.annualPriceMinor
                  : (plan.monthlyPriceMinor ?? 0);
            const hasAnnual =
              plan.kind === "subscription" &&
              plan.monthlyPriceMinor !== null &&
              plan.annualPriceMinor !== null;
            const tokenFeatures = plan.kind === "credit_pack" ? [] : [t`Weekly and monthly limits`];
            return (
              <PlanCard
                key={plan.id}
                highlighted={idx === 0}
                title={plan.name}
                titleAction={
                  hasAnnual && plan.monthlyPriceMinor && plan.annualPriceMinor ? (
                    <ByokIntervalToggle
                      monthlyCents={plan.monthlyPriceMinor}
                      annualCents={plan.annualPriceMinor}
                      value={interval}
                      onChange={setByokInterval}
                    />
                  ) : null
                }
                price={
                  <p className="text-display font-medium tracking-tight tabular-nums">
                    {formatSaasPrice(priceMinor, plan.currency, i18n.locale)}
                    {plan.kind === "subscription" ? (
                      <span className="text-body-sm font-normal text-muted-foreground">
                        {interval === "year" && plan.annualPriceMinor ? (
                          <Trans> / year</Trans>
                        ) : (
                          <Trans> / month</Trans>
                        )}
                      </span>
                    ) : null}
                  </p>
                }
                detail={plan.description ?? undefined}
                features={[...tokenFeatures, ...plan.features]}
                action={
                  <Button
                    className="w-full"
                    variant={idx === 0 ? "default" : "secondary"}
                    disabled={
                      pending ||
                      !status.canManage ||
                      (plan.kind === "credit_pack" &&
                        !status.hostedPlanId &&
                        status.state !== "active" &&
                        status.state !== "trialing")
                    }
                    onClick={() => setConfiguringPlan(plan)}
                  >
                    {plan.kind === "credit_pack" ? (
                      <Trans>Add credits</Trans>
                    ) : (
                      <Trans>Subscribe</Trans>
                    )}
                  </Button>
                }
              />
            );
          })}
        </div>
      )}
      {billingPortalOffered(status) ? (
        <Button
          className="self-center"
          variant="ghost"
          disabled={pending}
          onClick={() => void openPortal()}
        >
          <Trans>Manage billing</Trans>
        </Button>
      ) : null}
    </div>
  );
}
