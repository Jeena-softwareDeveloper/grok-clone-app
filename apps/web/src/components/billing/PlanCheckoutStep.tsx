import { Trans, useLingui } from "@lingui/react/macro";
import type { BillingCheckoutResult, ByokInterval, SaasPlanSummary } from "@rakazo/contracts";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldLabel,
  SectionHeading,
  Spinner,
} from "@rakazo/ui-web";
import { ArrowLeft, Check, CreditCard, Info, QrCode as QrCodeIcon } from "lucide-react";
import { useState } from "react";
import type { CardForm } from "../../lib/billing/card-details";
import { cardDetails, EMPTY_CARD_FORM, invalidCardFields } from "../../lib/billing/card-details";
import type { CheckoutPaymentPreference } from "../../lib/billing/in-page-checkout";
import { useCardPayment } from "../../lib/billing/use-card-payment";
import { LegalLinks, useLegalLinks } from "../legal/LegalLinks";
import { QrCode } from "../QrCode";
import { SettingsCard } from "../settings/SettingsRows";
import { CardDetailsFields } from "./CardDetailsFields";
import { CardVerifyDialog } from "./CardVerifyDialog";

export type PlanCheckoutDetails = {
  interval: ByokInterval;
  paymentMethod: CheckoutPaymentPreference;
  /**
   * Pays the started checkout with the card typed on this step, resolving true once paid. The
   * card stays inside this step: callers pass the checkout in and never see the card.
   */
  payByCard?: (result: BillingCheckoutResult) => Promise<boolean>;
};

const GST_RATE = 0.18;

export function formatSaasPrice(minor: number, currency: string, locale = "en-US"): string {
  const code = currency.toUpperCase();
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : locale, {
      style: "currency",
      currency: code,
      maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${code}`;
  }
}

function nextRenewalLabel(interval: ByokInterval, locale: string): string {
  const date = new Date();
  if (interval === "year") date.setFullYear(date.getFullYear() + 1);
  else date.setMonth(date.getMonth() + 1);
  return date.toLocaleDateString(locale || "en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function annualSavingsPercent(monthlyMinor: number, annualMinor: number): number {
  const yearlyMonthly = monthlyMinor * 12;
  if (yearlyMonthly <= 0 || annualMinor >= yearlyMonthly) return 0;
  return Math.round(((yearlyMonthly - annualMinor) / yearlyMonthly) * 100);
}

export function PlanCheckoutStep({
  plan,
  initialInterval,
  canManage,
  pending,
  qrImageUrl,
  qrPayload,
  qrNotice,
  onVerifyQr,
  onCancelQr,
  onBack,
  onConfirm,
}: {
  plan: SaasPlanSummary;
  initialInterval: ByokInterval;
  canManage: boolean;
  pending: boolean;
  qrImageUrl?: string | null;
  /** The `upi://` text to draw as a plain QR; the provider's poster image is the fallback. */
  qrPayload?: string | null;
  qrNotice?: string | null;
  onVerifyQr?: () => void;
  onCancelQr?: () => void;
  onBack: () => void;
  onConfirm: (details: PlanCheckoutDetails) => void;
}) {
  const { t, i18n } = useLingui();
  const legalLinks = useLegalLinks();
  const locale = i18n.locale || "en-US";
  const isSubscription = plan.kind === "subscription";
  const hasAnnual =
    isSubscription && plan.monthlyPriceMinor !== null && plan.annualPriceMinor !== null;
  const [interval, setBillingInterval] = useState<ByokInterval>(
    hasAnnual ? initialInterval : "month",
  );
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentPreference>("upi");
  const [agreed, setAgreed] = useState(false);
  const [card, setCard] = useState<CardForm>(EMPTY_CARD_FORM);
  const [checkedCard, setCheckedCard] = useState(false);
  const cardPayment = useCardPayment();
  const busy = pending || cardPayment.busy;
  const invalidCard = checkedCard ? invalidCardFields(card) : [];

  const monthlyMinor = plan.monthlyPriceMinor ?? 0;
  const annualMinor = plan.annualPriceMinor ?? monthlyMinor;
  const activeMinor =
    plan.kind === "credit_pack"
      ? monthlyMinor
      : interval === "year" && plan.annualPriceMinor !== null
        ? annualMinor
        : monthlyMinor;

  // Prices are GST-inclusive only in rupees; another currency shows no tax line.
  const isInr = plan.currency.toUpperCase() === "INR";
  // A UPI payment covers one period and does not renew on its own.
  const recurring = isSubscription && paymentMethod !== "upi";
  const subtotalMinor = isInr ? Math.round(activeMinor / (1 + GST_RATE)) : activeMinor;
  const taxMinor = activeMinor - subtotalMinor;
  const savingsPct = hasAnnual ? annualSavingsPercent(monthlyMinor, annualMinor) : 0;
  const renewalDate = nextRenewalLabel(interval, locale);
  const formattedTotal = formatSaasPrice(activeMinor, plan.currency, locale);

  function confirm() {
    if (busy || !agreed || !canManage) return;
    if (paymentMethod !== "card") {
      onConfirm({ interval, paymentMethod });
      return;
    }
    setCheckedCard(true);
    if (invalidCardFields(card).length) return;
    const details = cardDetails(card);
    onConfirm({
      interval,
      paymentMethod,
      payByCard: (result) => cardPayment.pay(result, details),
    });
  }

  return (
    <div data-testid="plan-configure-checkout" className="mx-auto w-full max-w-5xl px-6 py-8">
      <button
        type="button"
        disabled={busy}
        onClick={onBack}
        className="mb-6 inline-flex items-center gap-2 text-body-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        <Trans>Back to plans</Trans>
      </button>

      <div className="grid items-start gap-8 lg:grid-cols-[1.2fr_0.85fr] lg:gap-12">
        <div className="space-y-8">
          <div>
            <SectionHeading
              as="h1"
              className="text-heading1 font-semibold tracking-tight text-foreground"
            >
              <Trans>Configure your plan</Trans>
            </SectionHeading>

            {hasAnnual ? (
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {(["month", "year"] as const).map((choice) => {
                  const selected = interval === choice;
                  const minor = choice === "year" ? annualMinor : monthlyMinor;
                  return (
                    <button
                      key={choice}
                      type="button"
                      aria-pressed={selected}
                      disabled={pending}
                      onClick={() => setBillingInterval(choice)}
                      className={`flex flex-col rounded-xl p-4 text-left transition-colors border ${
                        selected
                          ? "border-primary bg-accent ring-1 ring-primary"
                          : "border-border bg-card hover:border-ring/50"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`flex size-4 items-center justify-center rounded-full border ${
                              selected ? "border-primary bg-primary" : "border-muted-foreground/50"
                            }`}
                          >
                            {selected ? (
                              <span className="size-1.5 rounded-full bg-primary-foreground" />
                            ) : null}
                          </span>
                          <span className="text-body-sm font-medium text-foreground">
                            {choice === "year" ? (
                              <Trans>{plan.name} annual</Trans>
                            ) : (
                              <Trans>{plan.name} monthly</Trans>
                            )}
                          </span>
                        </div>
                        {choice === "year" && savingsPct > 0 ? (
                          <span className="rounded-md bg-primary/15 px-2 py-0.5 text-caption font-semibold text-link">
                            <Trans>Save {savingsPct}%</Trans>
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-2.5 pl-6">
                        <p className="text-heading3 font-semibold text-foreground tabular-nums">
                          {formatSaasPrice(minor, plan.currency, locale)}
                        </p>
                        {isInr ? (
                          <p className="text-caption text-muted-foreground">
                            <Trans>(Includes GST)</Trans>
                          </p>
                        ) : null}
                        <p className="mt-1 text-caption text-muted-foreground">
                          {choice === "year" ? (
                            <Trans>Billed yearly</Trans>
                          ) : (
                            <Trans>Billed monthly</Trans>
                          )}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <section aria-labelledby="payment-method-heading" className="space-y-3">
            <SectionHeading
              as="h2"
              id="payment-method-heading"
              className="text-body font-semibold text-foreground"
            >
              <Trans>Payment method</Trans>
            </SectionHeading>
            <div className="space-y-2.5">
              {(
                [
                  {
                    id: "upi" as const,
                    title: t`UPI / QR / UPI Apps`,
                    subtitle: t`Open straight into UPI QR, Google Pay, PhonePe or Paytm`,
                    icon: QrCodeIcon,
                  },
                  {
                    id: "card" as const,
                    title: t`Credit or debit card`,
                    subtitle: t`Pay securely with Visa, Mastercard or RuPay`,
                    icon: CreditCard,
                  },
                ] as const
              ).map((method) => {
                const Icon = method.icon;
                const selected = paymentMethod === method.id;
                return (
                  <button
                    key={method.id}
                    type="button"
                    aria-pressed={selected}
                    disabled={busy}
                    onClick={() => setPaymentMethod(method.id)}
                    className={`flex w-full items-center gap-3.5 rounded-xl p-3.5 text-left transition-colors border ${
                      selected
                        ? "border-primary bg-accent ring-1 ring-primary"
                        : "border-border bg-card hover:border-ring/50"
                    }`}
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-popover text-foreground">
                      <Icon className="size-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-body-sm font-medium text-foreground">{method.title}</p>
                      <p className="text-caption text-muted-foreground">{method.subtitle}</p>
                    </div>
                    {selected ? (
                      <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>
            {paymentMethod === "card" ? (
              <>
                <CardDetailsFields
                  value={card}
                  onChange={setCard}
                  invalid={invalidCard}
                  disabled={busy}
                />
                {cardPayment.error ? <FieldError>{cardPayment.error}</FieldError> : null}
                <CardVerifyDialog
                  verification={cardPayment.verification}
                  onSubmitOtp={cardPayment.submitOtp}
                  onResendOtp={cardPayment.resendOtp}
                  onContinueAtBank={cardPayment.continueAtBank}
                  onCancel={cardPayment.cancel}
                />
              </>
            ) : null}
          </section>
        </div>

        <aside className="rounded-2xl border border-border bg-card p-6 shadow-sm lg:sticky lg:top-8">
          <SectionHeading as="h2" className="text-heading2 font-semibold text-foreground">
            {isSubscription ? <Trans>{plan.name} plan</Trans> : plan.name}
          </SectionHeading>

          <div className="mt-5 space-y-3 text-body-sm">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>
                {plan.kind === "credit_pack" ? (
                  plan.name
                ) : interval === "year" ? (
                  <Trans>{plan.name} annual</Trans>
                ) : (
                  <Trans>{plan.name} monthly</Trans>
                )}
              </span>
              <span className="text-foreground tabular-nums">
                {formatSaasPrice(subtotalMinor, plan.currency, locale)}
              </span>
            </div>
            <div className="flex items-center justify-between text-muted-foreground">
              <span>
                <Trans>Subtotal</Trans>
              </span>
              <span className="text-foreground tabular-nums">
                {formatSaasPrice(subtotalMinor, plan.currency, locale)}
              </span>
            </div>
            {isInr ? (
              <div className="flex items-center justify-between text-muted-foreground">
                <span>
                  <Trans>Tax (18% GST)</Trans>
                </span>
                <span className="text-foreground tabular-nums">
                  {formatSaasPrice(taxMinor, plan.currency, locale)}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between border-t border-border pt-3 text-body font-semibold text-foreground">
              <span>
                <Trans>Total due today</Trans>
              </span>
              <span className="tabular-nums">{formattedTotal}</span>
            </div>
          </div>

          <Dialog
            open={Boolean(qrImageUrl)}
            onOpenChange={(open) => (open ? null : onCancelQr?.())}
          >
            <DialogContent
              data-testid="direct-upi-qr"
              className="sm:max-w-sm"
              showCloseButton={Boolean(onCancelQr)}
            >
              <DialogHeader className="items-center text-center">
                <DialogTitle>
                  <Trans>Authorize payment with your app</Trans>
                </DialogTitle>
                <DialogDescription>
                  <Trans>
                    Scan this QR code using your preferred UPI app and follow the instructions to
                    pay.
                  </Trans>
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col items-center text-center">
                <div className="rounded-2xl border border-border bg-white p-3 shadow-xs">
                  {qrPayload ? (
                    <QrCode value={qrPayload} label={t`UPI QR Code`} size={224} />
                  ) : qrImageUrl ? (
                    <img src={qrImageUrl} alt={t`UPI QR Code`} className="h-auto w-56" />
                  ) : null}
                </div>
                <p className="mt-3 text-caption text-muted-foreground">
                  <Trans>Google Pay, PhonePe, Paytm or BHIM. Expires in 20 min</Trans>
                </p>
                <p className="mt-4 flex items-center gap-2 text-body-sm text-foreground">
                  <Spinner aria-hidden="true" />
                  <Trans>Waiting for your payment…</Trans>
                </p>
                {qrNotice ? (
                  <p role="status" className="mt-3 text-caption text-warning">
                    {qrNotice}
                  </p>
                ) : null}
                {/* Payment closes this by itself; the check is for when that signal is late. */}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mt-2"
                  disabled={pending}
                  onClick={onVerifyQr}
                >
                  {pending ? <Trans>Checking…</Trans> : <Trans>I’ve completed payment</Trans>}
                </Button>
                <p className="mt-3 text-caption text-muted-foreground">
                  <Trans>Powered by Razorpay</Trans>
                </p>
              </div>
            </DialogContent>
          </Dialog>

          <SettingsCard className="mt-5 flex items-start gap-2.5 bg-muted/60 p-3.5 text-caption leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0 text-foreground/70" aria-hidden="true" />
            {isSubscription && !recurring ? (
              <p>
                {interval === "year" ? (
                  <Trans>
                    This payment covers one year, until {renewalDate}. It does not renew on its own;
                    pay again to continue.
                  </Trans>
                ) : (
                  <Trans>
                    This payment covers one month, until {renewalDate}. It does not renew on its
                    own; pay again to continue.
                  </Trans>
                )}
              </p>
            ) : isSubscription ? (
              <p>
                {interval === "year" ? (
                  <Trans>
                    Your subscription will auto-renew on {renewalDate}. You will be charged{" "}
                    {formattedTotal}/year{isInr ? " (includes GST)" : ""}.
                  </Trans>
                ) : (
                  <Trans>
                    Your subscription will auto-renew on {renewalDate}. You will be charged{" "}
                    {formattedTotal}/month{isInr ? " (includes GST)" : ""}.
                  </Trans>
                )}
              </p>
            ) : (
              <p>
                <Trans>
                  One-time top-up purchase. Credits are added to your balance immediately and never
                  expire.
                </Trans>
              </p>
            )}
          </SettingsCard>

          <Field orientation="horizontal" className="mt-5">
            <Checkbox
              checked={agreed}
              onCheckedChange={(next) => setAgreed(next === true)}
              aria-label={
                recurring
                  ? t`Agree to recurring charges until you cancel`
                  : isSubscription
                    ? t`Agree to this payment for one period`
                    : t`Agree to this one-time credit pack charge`
              }
            />
            <FieldLabel className="text-caption font-normal leading-relaxed text-muted-foreground">
              {recurring ? (
                <Trans>
                  You agree that Jeenora Desk will charge your selected payment method in the amount
                  above now and on a recurring basis until you cancel in your account settings.
                </Trans>
              ) : isSubscription ? (
                <Trans>
                  You agree that Jeenora Desk will charge your selected payment method the amount
                  above once, for this period only.
                </Trans>
              ) : (
                <Trans>
                  You agree that Jeenora Desk will charge your selected payment method for this
                  one-time credit pack.
                </Trans>
              )}
            </FieldLabel>
          </Field>

          <Button
            type="button"
            size="xl"
            className="mt-5 w-full"
            disabled={busy || !agreed || !canManage}
            onClick={confirm}
          >
            {busy ? (
              <Trans>Working…</Trans>
            ) : isSubscription ? (
              <Trans>Subscribe</Trans>
            ) : (
              <Trans>Add credits</Trans>
            )}
          </Button>
          <LegalLinks links={legalLinks} pages={["terms", "privacy", "refunds"]} className="mt-4" />
        </aside>
      </div>
    </div>
  );
}
