import { Trans, useLingui } from "@lingui/react/macro";
import type { ByokInterval, SaasPlanSummary } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { ArrowLeft, Check, CreditCard, Info, QrCode, Wallet } from "lucide-react";
import { useState } from "react";
import type { CheckoutPaymentPreference } from "../../lib/billing/in-page-checkout";

const GST_RATE = 0.18;

const COUNTRIES = [
  { value: "IN", label: "India" },
  { value: "US", label: "United States" },
  { value: "GB", label: "United Kingdom" },
  { value: "SG", label: "Singapore" },
  { value: "AE", label: "United Arab Emirates" },
] as const;

const TAX_TYPES = [
  { value: "in_gst", label: "India (IN GST)", placeholder: "22AAAAA0000A1Z5 (optional)" },
  { value: "eu_vat", label: "VAT ID", placeholder: "VAT number (optional)" },
  { value: "other", label: "Tax ID", placeholder: "Tax ID (optional)" },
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

const inputClass =
  "h-10 w-full rounded-lg border border-input bg-popover px-3.5 text-body text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring";
const labelClass = "mb-1.5 block text-body-sm font-medium text-muted-foreground";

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
  const locale = i18n.locale || "en-US";
  const isSubscription = plan.kind === "subscription";
  const hasAnnual =
    isSubscription && plan.monthlyPriceMinor !== null && plan.annualPriceMinor !== null;
  const [interval, setInterval] = useState<ByokInterval>(hasAnnual ? initialInterval : "month");
  const [fullName, setFullName] = useState("");
  const [country, setCountry] = useState(plan.currency.toUpperCase() === "INR" ? "IN" : "US");
  const [address, setAddress] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [taxType, setTaxType] = useState<(typeof TAX_TYPES)[number]["value"]>("in_gst");
  const [taxId, setTaxId] = useState("");
  const [invoiceName, setInvoiceName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentPreference>("upi");
  const [agreed, setAgreed] = useState(true);

  const monthlyMinor = plan.monthlyPriceMinor ?? 0;
  const annualMinor = plan.annualPriceMinor ?? monthlyMinor;
  const activeMinor =
    plan.kind === "credit_pack"
      ? monthlyMinor
      : interval === "year" && plan.annualPriceMinor !== null
        ? annualMinor
        : monthlyMinor;

  const isInr = plan.currency.toUpperCase() === "INR" || country === "IN";
  const subtotalMinor = isInr ? Math.round(activeMinor / (1 + GST_RATE)) : activeMinor;
  const taxMinor = activeMinor - subtotalMinor;
  const savingsPct = hasAnnual ? annualSavingsPercent(monthlyMinor, annualMinor) : 0;
  const selectedTaxType = TAX_TYPES.find((item) => item.value === taxType) ?? TAX_TYPES[0];
  const renewalDate = nextRenewalLabel(interval, locale);
  const formattedTotal = formatSaasPrice(activeMinor, plan.currency, locale);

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
            <div>
              <label htmlFor="billing-full-name" className={labelClass}>
                <Trans>Full name</Trans>
              </label>
              <input
                id="billing-full-name"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t`Your full name`}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="billing-country" className={labelClass}>
                <Trans>Country or region</Trans>
              </label>
              <select
                id="billing-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className={inputClass}
              >
                {COUNTRIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="billing-address" className={labelClass}>
                <Trans>Address</Trans>
              </label>
              <input
                id="billing-address"
                type="text"
                autoComplete="street-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={t`Street, city, postal code`}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="billing-business" className={labelClass}>
                <Trans>Business name</Trans>
              </label>
              <input
                id="billing-business"
                type="text"
                autoComplete="organization"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder={t`Company (optional)`}
                className={inputClass}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="billing-tax-type" className={labelClass}>
                  <Trans>Tax ID type</Trans>
                </label>
                <select
                  id="billing-tax-type"
                  value={taxType}
                  onChange={(e) => setTaxType(e.target.value as typeof taxType)}
                  className={inputClass}
                >
                  {TAX_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="billing-tax-id" className={labelClass}>
                  <Trans>Tax ID</Trans>
                </label>
                <input
                  id="billing-tax-id"
                  type="text"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  placeholder={selectedTaxType.placeholder}
                  className={inputClass}
                />
              </div>
            </div>
            <div>
              <label htmlFor="billing-invoice-name" className={labelClass}>
                <Trans>Use a different name on invoices (optional)</Trans>
              </label>
              <input
                id="billing-invoice-name"
                type="text"
                value={invoiceName}
                onChange={(e) => setInvoiceName(e.target.value)}
                className={inputClass}
              />
            </div>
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

          {qrImageUrl ? (
            <div
              data-testid="direct-upi-qr"
              className="mt-5 flex flex-col items-center border-t border-border pt-5 text-center"
            >
              <div className="rounded-2xl border border-border bg-white p-3 shadow-xs">
                <img src={qrImageUrl} alt={t`UPI QR Code`} className="size-48 object-contain" />
              </div>
              <p className="mt-3 text-body-sm font-medium text-foreground">
                <Trans>Scan with any UPI app</Trans>
              </p>
              <p className="mt-1 text-caption text-muted-foreground">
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
              <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-caption">
                {onFallbackCheckout ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={onFallbackCheckout}
                    className="font-medium text-link hover:underline"
                  >
                    <Trans>Use another payment method</Trans>
                  </button>
                ) : null}
                {onCancelQr ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={onCancelQr}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <Trans>Cancel</Trans>
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-border bg-muted/60 p-3.5 text-caption leading-relaxed text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0 text-foreground/70" aria-hidden="true" />
                {isSubscription ? (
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

              <label className="mt-5 flex cursor-pointer items-start gap-2.5 text-caption leading-relaxed text-muted-foreground">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-0.5 size-4 rounded border-border accent-primary"
                />
                <span>
                  {isSubscription ? (
                    <Trans>
                      You agree that Jeenora Desk will charge your selected payment method in the
                      amount above now and on a recurring basis until you cancel in your account
                      settings.
                    </Trans>
                  ) : (
                    <Trans>
                      You agree that Jeenora Desk will charge your selected payment method for this
                      one-time credit pack.
                    </Trans>
                  )}
                </span>
              </label>

              <Button
                type="button"
                size="xl"
                className="mt-5 w-full"
                disabled={pending || !agreed || !canManage}
                onClick={() =>
                  onConfirm({
                    interval,
                    fullName: invoiceName.trim() || fullName.trim(),
                    paymentMethod,
                  })
                }
              >
                {pending ? (
                  <Trans>Working…</Trans>
                ) : isSubscription ? (
                  <Trans>Subscribe</Trans>
                ) : (
                  <Trans>Buy tokens</Trans>
                )}
              </Button>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
