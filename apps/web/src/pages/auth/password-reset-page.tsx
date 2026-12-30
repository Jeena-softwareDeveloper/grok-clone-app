import { Trans, useLingui } from "@lingui/react/macro";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@rakazo/core";
import { Button, Input, Label } from "@rakazo/ui-web";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { resolveResetMascot } from "../../components/account/TalkingMascot";
import { Notice } from "../../components/Notice";
import { authClient } from "../../lib/auth/auth";
import { authErrorText } from "../../lib/query/user-error";
import { AuthFrame, submitClass } from "./auth-frame";

const fieldClass = "mt-2";

export function PasswordResetPage() {
  const { t } = useLingui();
  const [params] = useSearchParams();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [complete, setComplete] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") || !params.get("token") ? t`This reset link is invalid or expired` : null,
  );
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const token = params.get("token");
    if (!token) return;
    if (password !== confirmation) {
      setError(t`Passwords do not match`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not reset password`));
        return;
      }
      setComplete(true);
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      setPending(false);
    }
  }
  const fields = [
    { id: "new-password", label: t`New password`, value: password, onChange: setPassword },
    {
      id: "confirm-password",
      label: t`Confirm password`,
      value: confirmation,
      onChange: setConfirmation,
    },
  ];
  const mascotReaction = resolveResetMascot({ complete, pending, error, passwordFocused, t });
  return (
    <AuthFrame
      onSubmit={submit}
      title={<Trans>Choose a new password</Trans>}
      emotion={mascotReaction.emotion}
      mascotMessage={mascotReaction.message}
      mascotIntroKey="reset"
    >
      {complete ? (
        <div role="status" className="w-full text-center">
          <p className="text-heading3">
            <Trans>Password updated</Trans>
          </p>
          <Link to="/sign-in" className="mt-6 inline-block font-medium">
            <Trans>Sign in</Trans>
          </Link>
        </div>
      ) : (
        <>
          {fields.map((field, index) => (
            <div key={field.id} className={`w-full ${index > 0 ? "mt-4" : ""}`}>
              <Label htmlFor={field.id} className="text-muted-foreground">
                {field.label}
              </Label>
              <Input
                id={field.id}
                name={field.id}
                autoComplete="new-password"
                type="password"
                required
                minLength={MIN_PASSWORD_LENGTH}
                maxLength={MAX_PASSWORD_LENGTH}
                value={field.value}
                onChange={(event) => field.onChange(event.target.value)}
                onFocus={() => setPasswordFocused(true)}
                onBlur={() => setPasswordFocused(false)}
                size="xl"
                className={fieldClass}
              />
            </div>
          ))}
          {error ? (
            <Notice tone="error" className="mt-3 w-full">
              {error}
            </Notice>
          ) : null}
          <Button
            type="submit"
            size="xl"
            disabled={pending || !params.get("token")}
            className={submitClass}
          >
            {pending ? <Trans>Working…</Trans> : <Trans>Reset password</Trans>}
          </Button>
          <Link to="/sign-in" className="mt-6 font-medium">
            <Trans>Back to sign in</Trans>
          </Link>
        </>
      )}
    </AuthFrame>
  );
}
