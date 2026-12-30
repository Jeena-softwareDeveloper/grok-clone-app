import { Trans, useLingui } from "@lingui/react/macro";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@rakazo/ui-web";
import { CreditCard } from "lucide-react";
import { useId } from "react";
import type { CardForm } from "../../lib/billing/card-details";
import {
  CARD_NETWORK_NAMES,
  cardNetwork,
  cvvLength,
  formatCardNumber,
  formatExpiry,
} from "../../lib/billing/card-details";
import { SettingsCard } from "../settings/SettingsRows";

/** The card typed on our page. Its values stay in this form until the provider's script takes them. */
export function CardDetailsFields({
  value,
  onChange,
  invalid,
  disabled,
}: {
  value: CardForm;
  onChange: (next: CardForm) => void;
  /** Fields to mark, once a submit found them wrong. */
  invalid: readonly (keyof CardForm)[];
  disabled: boolean;
}) {
  const { t } = useLingui();
  const id = useId();
  const network = cardNetwork(value.number);
  const set = (field: keyof CardForm, next: string) => onChange({ ...value, [field]: next });
  const messages: Record<keyof CardForm, string> = {
    number: t`Enter a valid card number`,
    expiry: t`Enter a valid expiry date`,
    cvv: t`Enter the security code`,
    name: t`Enter the name on the card`,
    contact: t`Enter a valid mobile number`,
  };
  const problem = (field: keyof CardForm) =>
    invalid.includes(field) ? (
      <FieldError id={`${id}-${field}-error`}>{messages[field]}</FieldError>
    ) : null;
  const errorProps = (field: keyof CardForm) =>
    invalid.includes(field)
      ? { "aria-invalid": true, "aria-describedby": `${id}-${field}-error` }
      : {};

  return (
    <SettingsCard className="bg-card">
      <FieldSet disabled={disabled}>
        <FieldLegend variant="label">
          <Trans>Card details</Trans>
        </FieldLegend>
        <FieldGroup className="gap-4">
          <Field data-invalid={invalid.includes("number")}>
            <FieldLabel htmlFor={`${id}-number`}>
              <Trans>Card number</Trans>
            </FieldLabel>
            <InputGroup>
              <InputGroupInput
                id={`${id}-number`}
                name="cardnumber"
                inputMode="numeric"
                autoComplete="cc-number"
                placeholder="1234 5678 9012 3456"
                value={value.number}
                onChange={(event) => set("number", formatCardNumber(event.target.value))}
                {...errorProps("number")}
              />
              <InputGroupAddon align="inline-end">
                {network ? (
                  <span className="text-caption font-semibold text-foreground">
                    {CARD_NETWORK_NAMES[network]}
                  </span>
                ) : (
                  <CreditCard aria-hidden="true" />
                )}
              </InputGroupAddon>
            </InputGroup>
            {problem("number")}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field data-invalid={invalid.includes("expiry")}>
              <FieldLabel htmlFor={`${id}-expiry`}>
                <Trans>Expiry date</Trans>
              </FieldLabel>
              <Input
                id={`${id}-expiry`}
                name="cc-exp"
                inputMode="numeric"
                autoComplete="cc-exp"
                placeholder={t`MM / YY`}
                value={value.expiry}
                onChange={(event) => set("expiry", formatExpiry(event.target.value))}
                {...errorProps("expiry")}
              />
              {problem("expiry")}
            </Field>
            <Field data-invalid={invalid.includes("cvv")}>
              <FieldLabel htmlFor={`${id}-cvv`}>
                <Trans>Security code</Trans>
              </FieldLabel>
              <Input
                id={`${id}-cvv`}
                name="cvc"
                inputMode="numeric"
                autoComplete="cc-csc"
                placeholder={network === "amex" ? "1234" : "123"}
                maxLength={cvvLength(value.number)}
                value={value.cvv}
                onChange={(event) => set("cvv", event.target.value.replace(/\D/g, ""))}
                {...errorProps("cvv")}
              />
              {problem("cvv")}
            </Field>
          </div>
          <Field data-invalid={invalid.includes("name")}>
            <FieldLabel htmlFor={`${id}-name`}>
              <Trans>Name on card</Trans>
            </FieldLabel>
            <Input
              id={`${id}-name`}
              name="ccname"
              autoComplete="cc-name"
              value={value.name}
              onChange={(event) => set("name", event.target.value)}
              {...errorProps("name")}
            />
            {problem("name")}
          </Field>
          <Field data-invalid={invalid.includes("contact")}>
            <FieldLabel htmlFor={`${id}-contact`}>
              <Trans>Mobile number</Trans>
            </FieldLabel>
            <Input
              id={`${id}-contact`}
              type="tel"
              autoComplete="tel"
              value={value.contact}
              onChange={(event) => set("contact", event.target.value)}
              {...errorProps("contact")}
            />
            {problem("contact")}
          </Field>
        </FieldGroup>
      </FieldSet>
    </SettingsCard>
  );
}
