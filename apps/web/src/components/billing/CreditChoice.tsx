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
import type { LucideIcon } from "lucide-react";
import { Check, Sprout, TreeDeciduous, Trees } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { paymentReturnPath } from "../../lib/auth/app-link";
import { useSignOut } from "../../lib/auth/sign-out";
import {
  openBillingCheckout,
  shouldShowUpiQr,
  staysOnDesktopUpiQr,
} from "../../lib/billing/in-page-checkout";
import { useUpiQrCheckout } from "../../lib/billing/use-upi-qr-checkout";
import { desktopBridge } from "../../lib/platform/desktop";
import type { RpcClient } from "../../lib/query/rpc";
import { rpc } from "../../lib/query/rpc";
import { AccountMenu } from "../account/AccountMenu";
import { InfoTooltip } from "../InfoTooltip";
import type { PlanCheckoutDetails } from "./PlanCheckoutStep";
import { formatSaasPrice, PlanCheckoutStep } from "./PlanCheckoutStep";
import { ByokIntervalToggle } from "./PlanControls";

/** A checked line on a plan, with more about it behind an info button when it needs it. */
type PlanFeature = string | { text: string; info: { label: string; text: string } };

/** Each step up the plan list grows the plant a little. */
const PLAN_ICONS = [Sprout, TreeDeciduous, Trees] as const;

/** One plan to choose: its name, price, the button that picks it, then what it includes. */
function PlanCard({
  icon: Icon,
  title,
  titleAction,
  detail,
  price,
  priceNote,
  action,
  actionNote,
  featuresIntro,
  features,
}: {
  icon: LucideIcon;
  title: ReactNode;
  /** Beside the icon, so cards side by side line up. */
  titleAction?: ReactNode;
  detail?: ReactNode;
  price: ReactNode;
  priceNote?: ReactNode;
  action: ReactNode;
  actionNote?: ReactNode;
  featuresIntro?: ReactNode;
  features: PlanFeature[];
}) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-4">
        <div className="flex min-h-9 w-full items-start justify-between gap-3">
          <Icon aria-hidden className="size-8 text-muted-foreground" strokeWidth={1.25} />
          {titleAction}
        </div>
        <div className="flex flex-col gap-0.5">
          <SectionHeading as="h2" variant="heading">
            {title}
          </SectionHeading>
          {detail ? <p className="text-body-sm text-muted-foreground">{detail}</p> : null}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex min-h-20 flex-col gap-1">
          {price}
          {priceNote ? <p className="text-caption text-muted-foreground">{priceNote}</p> : null}
        </div>
        <div className="flex flex-col items-center gap-2">
          {action}
          {actionNote ? <p className="text-caption text-muted-foreground">{actionNote}</p> : null}
        </div>
      </CardContent>
      <CardFooter className="flex flex-1 flex-col items-start gap-3 bg-transparent pt-5">
        {featuresIntro ? (
          <p className="text-body-sm text-muted-foreground">{featuresIntro}</p>
        ) : null}
        <ul className="space-y-2.5 text-body-sm">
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
      </CardFooter>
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
  const [plansFailed, setPlansFailed] = useState(false);
  const [plansAttempt, setPlansAttempt] = useState(0);
  const [configuringPlan, setConfiguringPlan] = useState<SaasPlanSummary | null>(null);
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
    setPlansFailed(false);
    if (typeof client.billing?.plans === "function") {
      void Promise.resolve(client.billing.plans(undefined, { signal }))
        .then((plans) => {
          if (!signal.aborted) setSaasPlans(Array.isArray(plans) ? plans : []);
        })
        .catch(() => {
          if (!signal.aborted) {
            setSaasPlans([]);
            setPlansFailed(true);
          }
        });
    } else setSaasPlans([]);
    return () => controller.abort();
  }, [client, plansAttempt]);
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
  const qr = useUpiQrCheckout({ status, client, onPaid: () => go(paymentReturnPath()) });
  async function confirmConfiguredPlan(plan: SaasPlanSummary, details: PlanCheckoutDetails) {
    if (typeof client.billing.startPlanCheckout !== "function") return;
    setPending(true);
    try {
      const result = await client.billing.startPlanCheckout({
        planId: plan.id,
        interval: plan.kind === "credit_pack" ? "month" : details.interval,
        paymentMethod: details.paymentMethod,
      });
      if (details.payByCard) {
        setPending(false);
        if (!(await details.payByCard(result))) return;
        toast.success(t`Payment received`);
        await afterPaid();
        return;
      }
      if (shouldShowUpiQr(details.paymentMethod, result.checkout?.qrImageUrl)) {
        qr.begin(result);
        return;
      }
      if (staysOnDesktopUpiQr(details.paymentMethod)) {
        toast.error(t`Could not create the UPI QR. Try again.`);
        return;
      }
      await openBillingCheckout(result, afterPaid, { paymentMethod: details.paymentMethod });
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
          pending={pending || qr.checking}
          qrImageUrl={qr.qrImageUrl}
          qrPayload={qr.qrPayload}
          qrNotice={qr.notice}
          onVerifyQr={() => void qr.verify()}
          onCancelQr={qr.cancel}
          onBack={() => {
            qr.cancel();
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
      className={`mx-auto flex min-h-dvh flex-col justify-center gap-8 px-6 py-12 ${
        plans.length >= 3 ? "max-w-5xl" : "max-w-3xl"
      }`}
    >
      {dismissible ? null : (
        <AccountMenu disabled={pending} signingOut={signingOut} onLogOut={() => void logOut()} />
      )}
      <div className="flex flex-col items-center gap-2 text-center">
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
        <div className="flex flex-col items-center gap-4">
          <p className="text-body text-muted-foreground">
            {plansFailed ? (
              <Trans>Could not load plans.</Trans>
            ) : (
              <Trans>No plans are available right now.</Trans>
            )}
          </p>
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => {
              setSaasPlans(null);
              setPlansAttempt((attempt) => attempt + 1);
            }}
          >
            <Trans>Try again</Trans>
          </Button>
          {dismissible ? null : (
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => go(paymentReturnPath() || "/app")}
            >
              <Trans>Continue</Trans>
            </Button>
          )}
        </div>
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
            const yearly = interval === "year" && Boolean(plan.annualPriceMinor);
            const isInr = plan.currency.toUpperCase() === "INR";
            const previous = idx > 0 ? plans[idx - 1] : undefined;
            const previousName =
              previous && previous.kind === plan.kind ? previous.name : undefined;
            const currencyCode = plan.currency.toUpperCase();
            return (
              <PlanCard
                key={plan.id}
                icon={PLAN_ICONS[Math.min(idx, PLAN_ICONS.length - 1)] ?? Sprout}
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
                detail={plan.description ?? undefined}
                price={
                  <p className="text-display font-medium tracking-tight tabular-nums">
                    {formatSaasPrice(priceMinor, plan.currency, i18n.locale)}
                  </p>
                }
                priceNote={
                  plan.kind === "subscription" ? (
                    <>
                      {yearly ? (
                        <Trans>{currencyCode} / year</Trans>
                      ) : (
                        <Trans>{currencyCode} / month</Trans>
                      )}
                      <br />
                      {yearly ? (
                        isInr ? (
                          <Trans>Billed yearly (includes GST)</Trans>
                        ) : (
                          <Trans>Billed yearly</Trans>
                        )
                      ) : isInr ? (
                        <Trans>Billed monthly (includes GST)</Trans>
                      ) : (
                        <Trans>Billed monthly</Trans>
                      )}
                    </>
                  ) : isInr ? (
                    <Trans>One-time (includes GST)</Trans>
                  ) : null
                }
                actionNote={
                  plan.kind === "subscription" ? (
                    <Trans>No commitment · Cancel anytime</Trans>
                  ) : null
                }
                featuresIntro={
                  previousName ? <Trans>Everything in {previousName}, and:</Trans> : null
                }
                features={[...(previousName ? [] : tokenFeatures), ...plan.features]}
                action={
                  <Button
                    className="w-full"
                    size="lg"
                    variant={idx === 0 ? "default" : "secondary"}
                    disabled={
                      pending ||
                      !status.canManage ||
                      (plan.kind === "credit_pack" && !status.hostedPlanId)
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
