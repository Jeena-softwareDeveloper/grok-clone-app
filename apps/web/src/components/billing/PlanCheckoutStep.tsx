import { Trans, useLingui } from "@lingui/react/macro";
import type { ByokInterval, SaasPlanSummary } from "@rakazo/contracts";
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
  Input,
  OptionSelect,
} from "@rakazo/ui-web";
import { ArrowLeft, Check, CreditCard, Info, QrCode, Wallet } from "lucide-react";
import { useState } from "react";
import type { CheckoutPaymentPreference } from "../../lib/billing/in-page-checkout";
import { LegalLinks, useLegalLinks } from "../legal/LegalLinks";

const GST_RATE = 0.18;

const TAX_TYPES = [
  { value: "in_gst", placeholder: "22AAAAA0000A1Z5" },
  { value: "eu_vat", placeholder: "VAT number" },
  { value: "other", placeholder: "Tax ID" },
] as const;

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
  qrNotice,
  onVerifyQr,
  onCancelQr,
  onFallbackCheckout,
  onBack,
  onConfirm,
}: {
  plan: SaasPlanSummary;
  initialInterval: ByokInterval;
  canManage: boolean;
  pending: boolean;
  qrImageUrl?: string | null;
  qrNotice?: string | null;
  onVerifyQr?: () => void;
  onCancelQr?: () => void;
  onFallbackCheckout?: () => void;
  onBack: () => void;
  onConfirm: (details: {
    interval: ByokInterval;
    fullName: string;
    paymentMethod: CheckoutPaymentPreference;
  }) => void;
}) {
  const { t, i18n } = useLingui();
  const legalLinks = useLegalLinks();
  const locale = i18n.locale || "en-US";
  const isSubscription = plan.kind === "subscription";
  const hasAnnual =
    isSubscription && plan.monthlyPriceMinor !== null && plan.annualPriceMinor !== null;
  const [interval, setInterval] = useState<ByokInterval>(hasAnnual ? initialInterval : "month");
  const [fullName, setFullName] = useState("");
  const [country, setCountry] = useState(plan.currency.toUpperCase() === "INR" ? "IN" : "US");
  const [address, setAddress] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [taxType, setTaxType] = useState<(typeof TAX_TYPES)[number]["value"]>(
    plan.currency.toUpperCase() === "INR" ? "in_gst" : "other",
  );
  const [taxId, setTaxId] = useState("");
  const [invoiceName, setInvoiceName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentPreference>("upi");
  const [agreed, setAgreed] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [addressTouched, setAddressTouched] = useState(false);
  const [countryTouched, setCountryTouched] = useState(false);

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
  const selectedTaxType = TAX_TYPES.find((item) => item.value === taxType) ?? TAX_TYPES[0];
  const renewalDate = nextRenewalLabel(interval, locale);
  const formattedTotal = formatSaasPrice(activeMinor, plan.currency, locale);
  const nameReady = fullName.trim().length > 0;
  const addressReady = address.trim().length > 0;
  const countryReady = country.trim().length > 0;
  const detailsReady = nameReady && addressReady && countryReady;
  const countries = [
    { value: "IN", label: t`India` },
    { value: "US", label: t`United States` },
    { value: "GB", label: t`United Kingdom` },
    { value: "SG", label: t`Singapore` },
    { value: "AE", label: t`United Arab Emirates` },
  ] as const;
  const taxTypes = [
    { value: "in_gst" as const, label: t`India (IN GST)` },
    { value: "eu_vat" as const, label: t`VAT ID` },
    { value: "other" as const, label: t`Tax ID` },
  ];

  function confirm() {
    setNameTouched(true);
    setAddressTouched(true);
    setCountryTouched(true);
    if (!detailsReady || pending || !agreed || !canManage) return;
    onConfirm({
      interval,
      fullName: invoiceName.trim() || fullName.trim(),
      paymentMethod,
    });
  }

  return (
    <div data-testid="plan-configure-checkout" className="mx-auto w-full max-w-5xl px-6 py-8">
      <button
        type="button"
        disabled={pending}
        onClick={onBack}
        className="mb-6 inline-flex items-center gap-2 text-body-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        <Trans>Back to plans</Trans>
      </button>

      <div className="grid items-start gap-8 lg:grid-cols-[1.2fr_0.85fr] lg:gap-12">
        <div className="space-y-8">
          <div>
            <h1 className="text-heading1 font-semibold tracking-tight text-foreground">
              <Trans>Configure your plan</Trans>
            </h1>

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
                      onClick={() => setInterval(choice)}
                      className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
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

          <section aria-labelledby="billing-info-heading" className="space-y-4">
            <h2 id="billing-info-heading" className="text-body font-semibold text-foreground">
              <Trans>Billing information</Trans>
            </h2>
            <Field data-invalid={nameTouched && !nameReady ? true : undefined}>
              <FieldLabel htmlFor="billing-full-name">
                <Trans>Full name</Trans>
              </FieldLabel>
              <Input
                id="billing-full-name"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                onBlur={() => setNameTouched(true)}
                placeholder={t`Your full name`}
              />
              {nameTouched && !nameReady ? (
                <FieldError>{t`Enter your full name.`}</FieldError>
              ) : null}
            </Field>
            <Field data-invalid={countryTouched && !countryReady ? true : undefined}>
              <FieldLabel htmlFor="billing-country">
                <Trans>Country or region</Trans>
              </FieldLabel>
              <OptionSelect
                id="billing-country"
                value={country}
                onValueChange={(next) => {
                  setCountry(next);
                  setCountryTouched(true);
                }}
                options={countries}
              />
              {countryTouched && !countryReady ? (
                <FieldError>{t`Choose a country or region.`}</FieldError>
              ) : null}
            </Field>
            <Field data-invalid={addressTouched && !addressReady ? true : undefined}>
              <FieldLabel htmlFor="billing-address">
                <Trans>Address</Trans>
              </FieldLabel>
              <Input
                id="billing-address"
                autoComplete="street-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                onBlur={() => setAddressTouched(true)}
                placeholder={t`Street, city, postal code`}
              />
              {addressTouched && !addressReady ? (
                <FieldError>{t`Enter your address.`}</FieldError>
              ) : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="billing-business">
                <Trans>Business name</Trans>
              </FieldLabel>
              <Input
                id="billing-business"
                autoComplete="organization"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder={t`Company (optional)`}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="billing-tax-type">
                  <Trans>Tax ID type</Trans>
                </FieldLabel>
                <OptionSelect
                  id="billing-tax-type"
                  value={taxType}
                  onValueChange={setTaxType}
                  options={taxTypes}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="billing-tax-id">
                  <Trans>Tax ID</Trans>
                </FieldLabel>
                <Input
                  id="billing-tax-id"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  placeholder={selectedTaxType.placeholder}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="billing-invoice-name">
                <Trans>Use a different name on invoices (optional)</Trans>
              </FieldLabel>
              <Input
                id="billing-invoice-name"
                value={invoiceName}
                onChange={(e) => setInvoiceName(e.target.value)}
              />
            </Field>
          </section>

          <section aria-labelledby="payment-method-heading" className="space-y-3">
            <h2 id="payment-method-heading" className="text-body font-semibold text-foreground">
              <Trans>Payment method</Trans>
            </h2>
            <div className="space-y-2.5">
              {(
                [
                  {
                    id: "upi" as const,
                    title: t`UPI / QR / UPI Apps`,
                    subtitle: t`Open straight into UPI QR, Google Pay, PhonePe or Paytm`,
                    icon: QrCode,
                  },
                  {
                    id: "card" as const,
                    title: t`Card / Netbanking`,
                    subtitle: t`Pay securely with Visa, Mastercard, RuPay or Netbanking`,
                    icon: CreditCard,
                  },
                  {
                    id: "all" as const,
                    title: t`All payment options`,
                    subtitle: t`Choose any enabled method at checkout`,
                    icon: Wallet,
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
                    disabled={pending}
                    onClick={() => setPaymentMethod(method.id)}
                    className={`flex w-full items-center gap-3.5 rounded-xl border p-3.5 text-left transition-colors ${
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
          </section>
        </div>

        <aside className="rounded-2xl border border-border bg-card p-6 shadow-sm lg:sticky lg:top-8">
          <h2 className="text-heading2 font-semibold text-foreground">
            {isSubscription ? <Trans>{plan.name} plan</Trans> : plan.name}
          </h2>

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
                  {qrImageUrl ? (
                    <img src={qrImageUrl} alt={t`UPI QR Code`} className="size-48 object-contain" />
                  ) : null}
                </div>
                <p className="mt-3 text-caption text-muted-foreground">
                  <Trans>Google Pay, PhonePe, Paytm or BHIM · Expires in 15 min</Trans>
                </p>
                {qrNotice ? (
                  <p role="status" className="mt-3 text-caption text-warning">
                    {qrNotice}
                  </p>
                ) : null}
                <Button
                  type="button"
                  size="xl"
                  className="mt-4 w-full"
                  disabled={pending}
                  onClick={onVerifyQr}
                >
                  {pending ? <Trans>Checking…</Trans> : <Trans>I’ve completed payment</Trans>}
                </Button>
                {onFallbackCheckout ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={onFallbackCheckout}
                    className="mt-3 text-caption font-medium text-link hover:underline"
                  >
                    <Trans>Use another payment method</Trans>
                  </button>
                ) : null}
                <p className="mt-3 text-caption text-muted-foreground">
                  <Trans>Powered by Razorpay</Trans>
                </p>
              </div>
            </DialogContent>
          </Dialog>
          <>
            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-border bg-muted/60 p-3.5 text-caption leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0 text-foreground/70" aria-hidden="true" />
              {isSubscription && !recurring ? (
                <p>
                  {interval === "year" ? (
                    <Trans>
                      This payment covers one year, until {renewalDate}. It does not renew on its
                      own; pay again to continue.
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
                    One-time top-up purchase. Credits are added to your balance immediately and
                    never expire.
                  </Trans>
                </p>
              )}
            </div>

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
                    You agree that Jeenora Desk will charge your selected payment method in the
                    amount above now and on a recurring basis until you cancel in your account
                    settings.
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
              disabled={pending || !agreed || !canManage || !detailsReady}
              onClick={confirm}
            >
              {pending ? (
                <Trans>Working…</Trans>
              ) : isSubscription ? (
                <Trans>Subscribe</Trans>
              ) : (
                <Trans>Add credits</Trans>
              )}
            </Button>
            <LegalLinks
              links={legalLinks}
              pages={["terms", "privacy", "refunds"]}
              className="mt-4"
            />
          </>
        </aside>
      </div>
    </div>
  );
}
