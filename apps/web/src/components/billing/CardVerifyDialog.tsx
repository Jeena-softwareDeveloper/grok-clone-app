import { Trans, useLingui } from "@lingui/react/macro";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldLabel,
  Input,
} from "@rakazo/ui-web";
import { useId, useState } from "react";
import type { CardVerification } from "../../lib/billing/use-card-payment";

/** The bank's check on a card payment: its one-time code typed here, or its own page. */
export function CardVerifyDialog({
  verification,
  onSubmitOtp,
  onResendOtp,
  onContinueAtBank,
  onCancel,
}: {
  verification: CardVerification | null;
  onSubmitOtp: (otp: string) => void;
  onResendOtp: () => void;
  onContinueAtBank: () => void;
  onCancel: () => void;
}) {
  const { t } = useLingui();
  const id = useId();
  const [otp, setOtp] = useState("");
  const code = otp.replace(/\D/g, "");
  const submitting = verification?.kind === "otp" && verification.submitting;

  return (
    <Dialog
      open={verification !== null}
      onOpenChange={(open) => {
        if (open) return;
        setOtp("");
        onCancel();
      }}
    >
      <DialogContent data-testid="card-verify" className="sm:max-w-sm">
        {verification?.kind === "otp" ? (
          <>
            <DialogHeader>
              <DialogTitle>
                <Trans>Enter the code from your bank</Trans>
              </DialogTitle>
              <DialogDescription>
                <Trans>
                  Your bank sent a one-time code to the mobile number linked to this card.
                </Trans>
              </DialogDescription>
            </DialogHeader>
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (!code || submitting) return;
                onSubmitOtp(code);
                setOtp("");
              }}
            >
              <Field data-invalid={verification.retry}>
                <FieldLabel htmlFor={`${id}-otp`}>
                  <Trans>One-time code</Trans>
                </FieldLabel>
                <Input
                  id={`${id}-otp`}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={8}
                  value={otp}
                  disabled={submitting}
                  aria-invalid={verification.retry || undefined}
                  onChange={(event) => setOtp(event.target.value)}
                />
                {verification.retry ? (
                  <FieldError>{t`That code did not match. Try again.`}</FieldError>
                ) : null}
              </Field>
              <Button type="submit" className="w-full" disabled={!code || submitting}>
                {submitting ? <Trans>Verifying…</Trans> : <Trans>Verify</Trans>}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={submitting}
                onClick={onResendOtp}
              >
                <Trans>Send a new code</Trans>
              </Button>
            </form>
          </>
        ) : verification?.kind === "bank" ? (
          <>
            <DialogHeader>
              <DialogTitle>
                <Trans>Verify with your bank</Trans>
              </DialogTitle>
              <DialogDescription>
                <Trans>Your bank confirms this payment on its own page, in a new window.</Trans>
              </DialogDescription>
            </DialogHeader>
            <Button type="button" className="w-full" onClick={onContinueAtBank}>
              <Trans>Continue to your bank</Trans>
            </Button>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
