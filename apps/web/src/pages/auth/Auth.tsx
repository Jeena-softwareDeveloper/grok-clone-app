import { Trans } from "@lingui/react/macro";
import type { AuthMode } from "@rakazo/core";
import { formatEmailCodeCountdown, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@rakazo/core";
import {
  Button,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  JeenoraEmblem,
  Label,
  SectionHeading,
} from "@rakazo/ui-web";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Mail,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { Link, Navigate } from "react-router-dom";
import { AuthAccountSwitch } from "../../components/account/AuthAccountSwitch";
import { EMAIL_CODE_LENGTH, EmailCodeInput } from "../../components/account/EmailCodeInput";
import { PasskeySignIn } from "../../components/account/PasskeySignIn";
import { SocialSignInButtons } from "../../components/account/SocialSignInButtons";
import { resolveAuthMascot } from "../../components/account/TalkingMascot";
import { LegalLinks } from "../../components/legal/LegalLinks";
import { Notice } from "../../components/Notice";
import { cancelAddingAccount } from "../../lib/auth/account-switching";
import { AuthFrame, AuthSplitShell, submitClass } from "./auth-frame";
import { PasswordResetUnavailable } from "./PasswordResetUnavailable";
import { useAuthPage } from "./use-auth-page";

const fieldClass = "mt-2";

export function AuthPage({
  mode,
  at,
  addingAccount = false,
}: {
  mode: AuthMode;
  /** Where the form lives when another screen shows it in place of sign-in's own address. */
  at?: string;
  /** Someone signed in is adding another account, so the page offers a way back. */
  addingAccount?: boolean;
}) {
  const {
    capabilityError,
    chooser,
    chooserPath,
    code,
    codeMode,
    codeStep,
    dispatch,
    email,
    emailStep,
    emailTypoHint,
    enterApp,
    error,
    errorReactionCount,
    firstAccountCreated,
    firstAccountSetup,
    focusedField,
    googleProvider,
    leaveCodeStep,
    location,
    mascotErrorAck,
    navigate,
    next,
    nextQuery,
    otpScreen,
    passkey,
    password,
    passwordFieldId,
    passwordStep,
    pending,
    presented,
    providers,
    resendCode,
    resendSeconds,
    reset,
    resetUnavailable,
    sent,
    setCode,
    setEmailBlurred,
    setError,
    setFocusedField,
    setPassword,
    setupToken,
    showAccountSwitch,
    signInAsDemo,
    signInWithProvider,
    submit,
    title,
    updateEmail,
    updateField,
    useCode,
    verifyCode,
    t,
  } = useAuthPage({ mode, at, addingAccount });
  if (!sent && !reset && !capabilityError) {
    return <div className="h-full bg-background" />;
  }
  const focusProps = (field: "name" | "email" | "password" | "code", onAlsoBlur?: () => void) => ({
    onFocus: () => setFocusedField(field),
    onBlur: () => {
      onAlsoBlur?.();
      setFocusedField((current) => (current === field ? null : current));
    },
  });
  const mascot = resolveAuthMascot({
    mode,
    pending,
    sent,
    firstAccountCreated,
    error: mascotErrorAck ? null : error,
    focusedField,
    firstName: "",
    hasDetails: Boolean(email.trim() || password),
    t,
  });
  const accountCreatedNotice = firstAccountCreated ? (
    <p role="status" className="mb-4 text-center text-body text-muted-foreground">
      <Trans>Your account was created.</Trans>
    </p>
  ) : null;
  if (firstAccountSetup) {
    const setupError = error ? (
      <Notice tone="error" className="mt-3">
        {error}
      </Notice>
    ) : null;
    return (
      <AuthFrame
        title={<Trans>Set up Jeenora Desk</Trans>}
        onSubmit={submit}
        emotion={mascot.emotion}
        mascotMessage={mascot.message}
        mascotIntroKey="setup"
        mascotReactionKey={errorReactionCount}
      >
        {setupToken ? (
          <>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="setup-email">
                  <Trans>Email</Trans>
                </FieldLabel>
                <Input
                  id="setup-email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(event) => updateEmail(event.target.value)}
                  {...focusProps("email", () => setEmailBlurred(true))}
                />
                {emailTypoHint}
              </Field>
              <Field>
                <FieldLabel htmlFor="setup-password">
                  <Trans>Password</Trans>
                </FieldLabel>
                <Input
                  id="setup-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={16}
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={password}
                  onChange={(event) => updateField(setPassword)(event.target.value)}
                  {...focusProps("password")}
                />
              </Field>
            </FieldGroup>
            {setupError}
            <Button className={submitClass} type="submit" disabled={pending}>
              <Trans>Create account</Trans>
            </Button>
          </>
        ) : (
          <>
            {setupError ?? (
              <p className="text-center text-body text-muted-foreground">
                <Trans>Open the setup link from your server.</Trans>
              </p>
            )}
            <a
              className="text-body text-muted-foreground underline"
              href="https://jeenora.com/docs/self-host-accounts#first-account-setup-link"
            >
              <Trans>Get a setup link</Trans>
            </a>
          </>
        )}
      </AuthFrame>
    );
  }

  if (!sent && mode === "up" && reset?.registrationOpen === false) {
    return <Navigate to={`/sign-in${nextQuery}`} replace />;
  }

  if (chooser) {
    return (
      <AuthSplitShell hideShowcaseOnMobile={false}>
        <div className="mx-auto flex min-h-full w-full max-w-[440px] flex-col justify-between rounded-none border-0 bg-background px-5 py-4 sm:min-h-[530px] sm:rounded-3xl sm:border sm:border-border sm:bg-card sm:p-9 sm:shadow-sm">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-border bg-popover px-3 py-1 text-caption font-semibold text-foreground shadow-xs">
              <JeenoraEmblem size={18} />
              <span>Jeenora Desk</span>
            </div>
            <SectionHeading
              as="h1"
              className="mt-5 text-balance text-display font-bold tracking-tight text-foreground"
            >
              {mode === "up" ? <Trans>Create your account</Trans> : <Trans>Welcome back</Trans>}
            </SectionHeading>
            <p className="mt-2 text-body text-muted-foreground">
              {mode === "up" ? (
                <Trans>Start your workspace with Google or an instant email code.</Trans>
              ) : (
                <Trans>Sign in to continue to your workspace.</Trans>
              )}
            </p>
          </div>

          <div className="my-auto py-4 sm:py-7">
            {accountCreatedNotice}
            <SocialSignInButtons
              providers={providers}
              disabled={pending || passkey.pending}
              onPress={(providerId) => void signInWithProvider(providerId)}
              onEmail={() => {
                setError(null);
                navigate(`${chooserPath}/email${nextQuery}`, {
                  state: { ...location.state, authChooser: true },
                });
              }}
              onPasskey={mode === "in" && passkey.supported ? () => passkey.start() : undefined}
            />
            {error ? (
              <Notice tone="error" className="mt-4">
                {error}
              </Notice>
            ) : null}
          </div>

          <div className="flex flex-col items-center gap-2 border-t border-border/70 pt-3 sm:pt-5">
            <p className="inline-flex items-center gap-1.5 text-center text-caption text-muted-foreground">
              <ShieldCheck className="size-3.5 text-success" aria-hidden="true" />
              <Trans>Secured by Jeenora Desk</Trans>
            </p>
            {mode === "up" ? <LegalLinks /> : null}
            {addingAccount ? (
              <Button
                type="button"
                variant="text"
                size="sm"
                className="text-muted-foreground hover:text-foreground"
                onClick={cancelAddingAccount}
              >
                <Trans>Cancel</Trans>
              </Button>
            ) : null}
          </div>
        </div>
      </AuthSplitShell>
    );
  }

  if (otpScreen) {
    return (
      <AuthSplitShell hideShowcaseOnMobile>
        <form
          onSubmit={submit}
          className="mx-auto flex min-h-full w-full max-w-[440px] flex-col justify-between rounded-none border-0 bg-background p-6 sm:min-h-[530px] sm:rounded-3xl sm:border sm:border-border sm:bg-card sm:p-9 sm:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label={t`Back`}
              disabled={pending}
              onClick={() => {
                setError(null);
                if (codeStep || passwordStep) {
                  leaveCodeStep();
                } else if (location.state?.authChooser) {
                  navigate(-1);
                } else {
                  navigate(`${chooserPath}${nextQuery}`, { replace: true });
                }
              }}
              className="flex size-10 items-center justify-center rounded-full border border-border bg-popover text-foreground shadow-xs transition-colors hover:bg-muted"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span className="sr-only">
                <Trans>Back</Trans>
              </span>
            </button>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border border-border bg-popover px-3 py-1 text-label font-semibold ${
                codeStep || passwordStep ? "text-success" : "text-link"
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${codeStep || passwordStep ? "bg-success" : "bg-unread"}`}
              />
              {codeStep || passwordStep ? <Trans>Step 2 of 2</Trans> : <Trans>Step 1 of 2</Trans>}
            </span>
          </div>

          <div className="my-auto py-7">
            <div className="mb-6 flex flex-col items-center text-center">
              {codeStep || passwordStep ? (
                <div className="flex size-18 items-center justify-center rounded-full bg-success/10">
                  <div className="flex size-13 items-center justify-center rounded-2xl border border-border bg-popover shadow-sm">
                    <ShieldCheck className="size-6 text-success" aria-hidden="true" />
                  </div>
                </div>
              ) : (
                <div className="relative flex size-14 items-center justify-center rounded-2xl border border-border bg-popover shadow-sm">
                  <Mail className="size-6 text-link" aria-hidden="true" />
                  <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-card bg-success" />
                </div>
              )}
              <SectionHeading
                as="h1"
                aria-live="polite"
                className="mt-4 text-balance text-heading1 font-bold tracking-tight text-foreground"
              >
                {codeStep ? (
                  <Trans>Enter 6-Digit Code</Trans>
                ) : passwordStep ? (
                  <Trans>Enter Password</Trans>
                ) : (
                  <Trans>Sign in with Email</Trans>
                )}
              </SectionHeading>
              {codeStep ? (
                <p className="mt-2 flex flex-wrap items-center justify-center gap-1 text-body text-muted-foreground">
                  <span>
                    <Trans>Sent to</Trans>
                  </span>
                  <span className="font-semibold text-foreground">{email.trim()}</span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={leaveCodeStep}
                    className="font-semibold text-link hover:underline"
                  >
                    <Trans>Change</Trans>
                  </button>
                </p>
              ) : passwordStep ? (
                <p className="mt-2 flex flex-wrap items-center justify-center gap-1 text-body text-muted-foreground">
                  <span>
                    <Trans>Signing in as</Trans>
                  </span>
                  <span className="font-semibold text-foreground">{email.trim()}</span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={leaveCodeStep}
                    className="font-semibold text-link hover:underline"
                  >
                    <Trans>Change</Trans>
                  </button>
                </p>
              ) : (
                <p className="mt-2 max-w-[300px] text-body text-muted-foreground">
                  <Trans>We will send a 6-digit verification code to your inbox.</Trans>
                </p>
              )}
            </div>

            {codeStep ? (
              <div>
                <EmailCodeInput
                  value={code}
                  onChange={setCode}
                  onComplete={(value) => void verifyCode(value)}
                />
                <div className="mt-4 flex items-center justify-between text-body-sm">
                  <span className="text-muted-foreground">
                    <Trans>Didn’t get the code?</Trans>
                  </span>
                  {resendSeconds > 0 ? (
                    <span className="font-semibold text-foreground tabular-nums">
                      {t`Resend in ${formatEmailCodeCountdown(resendSeconds)}`}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => void resendCode()}
                      className="font-semibold text-link hover:underline"
                    >
                      <Trans>Resend code</Trans>
                    </button>
                  )}
                </div>
              </div>
            ) : passwordStep ? (
              <div className="w-full">
                <Label
                  htmlFor={passwordFieldId}
                  className="text-body-sm font-semibold text-foreground"
                >
                  <Trans>Password</Trans>
                </Label>
                <Input
                  id={passwordFieldId}
                  name="password"
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(e) => updateField(setPassword)(e.target.value)}
                  {...focusProps("password")}
                  placeholder={t`Password`}
                  type="password"
                  required
                  maxLength={MAX_PASSWORD_LENGTH}
                  size="xl"
                  className={fieldClass}
                />
                {reset?.passwordReset ? (
                  <div className="mt-2 text-right text-body-sm">
                    <Link
                      to={`/forgot-password${next ? `?next=${encodeURIComponent(next)}` : ""}`}
                      className="font-medium text-link hover:underline"
                    >
                      <Trans>Forgot password?</Trans>
                    </Link>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="w-full">
                <Label htmlFor="email" className="text-body-sm font-semibold text-foreground">
                  <Trans>Email</Trans>
                </Label>
                <div className="mt-2 flex h-12 items-center gap-2.5 rounded-full border border-border bg-popover px-4 focus-within:ring-2 focus-within:ring-ring">
                  <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <input
                    id="email"
                    name="email"
                    autoComplete={mode === "in" ? "username webauthn" : "username"}
                    value={email}
                    onChange={(event) => updateEmail(event.target.value)}
                    {...focusProps("email", () => setEmailBlurred(true))}
                    placeholder={t`you@company.com`}
                    type="email"
                    required
                    className="w-full min-w-0 bg-transparent text-body text-foreground placeholder:text-muted-foreground focus:outline-none"
                  />
                </div>
                {emailTypoHint}
                <p className="mt-3 flex items-center gap-1.5 px-1 text-body-sm text-muted-foreground">
                  <Zap className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                  <Trans>Instant OTP. No password needed</Trans>
                </p>
              </div>
            )}

            {error ? (
              <Notice tone="error" className="mt-3 w-full">
                {error}
              </Notice>
            ) : null}

            <Button
              type="submit"
              size="xl"
              disabled={pending || (codeStep && code.length < EMAIL_CODE_LENGTH)}
              className="mt-5 w-full rounded-full bg-primary text-body-lg font-semibold text-primary-foreground shadow-none hover:bg-primary/90"
            >
              {pending ? (
                <Trans>Working…</Trans>
              ) : codeStep ? (
                <>
                  <Trans>Verify & Continue</Trans>
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                </>
              ) : passwordStep ? (
                <>
                  <Trans>Sign in</Trans>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </>
              ) : (
                <>
                  <Trans>Send Verification Code</Trans>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </>
              )}
            </Button>

            {reset?.demoAccount && !codeStep && !passwordStep ? (
              <Button
                type="button"
                variant="outline"
                size="xl"
                disabled={pending}
                className="mt-3 w-full rounded-full shadow-none"
                onClick={() => reset.demoAccount && void signInAsDemo(reset.demoAccount)}
              >
                <Trans>Sign in with demo account</Trans>
              </Button>
            ) : null}

            {!codeStep && !passwordStep && showAccountSwitch ? (
              <AuthAccountSwitch
                mode={mode}
                presented={presented}
                nextQuery={nextQuery}
                state={location.state}
              />
            ) : null}
          </div>

          <div className="flex flex-col items-center gap-2 border-t border-border/70 pt-4">
            {codeStep ? (
              <p className="text-center text-body-sm text-muted-foreground">
                <Trans>Check spam or promotions if not in inbox</Trans>
              </p>
            ) : passwordStep ? (
              <p className="inline-flex items-center gap-1.5 text-center text-caption text-muted-foreground">
                <ShieldCheck className="size-3.5 text-success" aria-hidden="true" />
                <Trans>Secured by Jeenora Desk</Trans>
              </p>
            ) : (
              <>
                {googleProvider ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void signInWithProvider(googleProvider.id)}
                    className="text-body-sm font-semibold text-link hover:underline"
                  >
                    <Trans>Use Google instead</Trans>
                  </button>
                ) : providers.length > 0 ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      if (location.state?.authChooser) navigate(-1);
                      else navigate(`${chooserPath}${nextQuery}`, { replace: true });
                    }}
                    className="text-body-sm font-semibold text-link hover:underline"
                  >
                    <Trans>Use another sign-in method</Trans>
                  </button>
                ) : null}
                <p className="inline-flex items-center gap-1.5 text-center text-caption text-muted-foreground">
                  <ShieldCheck className="size-3.5 text-success" aria-hidden="true" />
                  <Trans>Secured by Jeenora Desk</Trans>
                </p>
              </>
            )}
          </div>
        </form>
      </AuthSplitShell>
    );
  }

  return (
    <AuthFrame
      onSubmit={submit}
      title={title}
      surface={presented}
      emotion={mascot.emotion}
      mascotMessage={mascot.message}
      mascotIntroKey={mode}
      mascotReactionKey={errorReactionCount}
      leading={
        presented && emailStep ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => {
              setError(null);
              if (location.state?.authChooser) navigate(-1);
              else navigate(`${chooserPath}${nextQuery}`, { replace: true });
            }}
          >
            <ChevronLeft />
            <Trans>Back</Trans>
          </Button>
        ) : addingAccount ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={cancelAddingAccount}
          >
            <ChevronLeft />
            <Trans>Cancel</Trans>
          </Button>
        ) : null
      }
    >
      {accountCreatedNotice}
      {sent ? (
        <div className="w-full text-center">
          <Link to={`/sign-in${nextQuery}`} className="font-medium text-foreground">
            <Trans>Back to sign in</Trans>
          </Link>
        </div>
      ) : (
        <>
          {capabilityError ? (
            <div role="alert" className="w-full text-center">
              <p>
                <Trans>Could not load sign-in options</Trans>
              </p>
              <Button type="button" variant="outline" onClick={() => dispatch({ type: "retry" })}>
                <Trans>Retry</Trans>
              </Button>
            </div>
          ) : null}
          {!reset?.passwordAuth && mode !== "forgot" ? (
            <SocialSignInButtons
              providers={providers}
              disabled={pending}
              onPress={(providerId) => void signInWithProvider(providerId)}
            />
          ) : null}
          {error && !reset?.passwordAuth ? (
            <Notice tone="error" className="mx-auto mt-4 w-full max-w-sm">
              {error}
            </Notice>
          ) : null}
          {chooser ? (
            <>
              <SocialSignInButtons
                providers={providers}
                disabled={pending || passkey.pending}
                onPress={(providerId) => void signInWithProvider(providerId)}
                onEmail={() => {
                  setError(null);
                  navigate(`${chooserPath}/email${nextQuery}`, { state: { authChooser: true } });
                }}
                onPasskey={mode === "in" && passkey.supported ? passkey.start : undefined}
              />
              {error ? (
                <Notice tone="error" className="mx-auto mt-4 w-full max-w-sm">
                  {error}
                </Notice>
              ) : null}
              {showAccountSwitch ? (
                <p className="mt-8 text-center text-muted-foreground">
                  {mode === "in" ? (
                    <>
                      <Trans>Don’t have an account?</Trans>{" "}
                      <Link to={`/sign-up${nextQuery}`} className="font-medium text-foreground">
                        <Trans>Sign up</Trans>
                      </Link>
                    </>
                  ) : (
                    <>
                      <Trans>Already have an account?</Trans>{" "}
                      <Link to={`/sign-in${nextQuery}`} className="font-medium text-foreground">
                        <Trans>Sign in</Trans>
                      </Link>
                    </>
                  )}
                </p>
              ) : null}
            </>
          ) : null}
          {reset?.passwordAuth && !chooser ? (
            <>
              {resetUnavailable ? (
                <PasswordResetUnavailable />
              ) : (
                <>
                  {codeStep ? (
                    <EmailCodeInput
                      value={code}
                      onChange={setCode}
                      onComplete={(value) => void verifyCode(value)}
                    />
                  ) : (
                    <div className="w-full">
                      <Label htmlFor="email" className="text-muted-foreground">
                        <Trans>Email</Trans>
                      </Label>
                      <Input
                        id="email"
                        name="email"
                        autoComplete={mode === "in" ? "username webauthn" : "username"}
                        value={email}
                        onChange={(event) => updateEmail(event.target.value)}
                        {...focusProps("email", () => setEmailBlurred(true))}
                        placeholder={t`Your email address`}
                        type="email"
                        required
                        size="xl"
                        className={fieldClass}
                      />
                      {emailTypoHint}
                    </div>
                  )}
                  {mode !== "forgot" && !codeStep && !useCode ? (
                    <div className="mt-4 w-full">
                      <Label htmlFor={passwordFieldId} className="text-muted-foreground">
                        <Trans>Password</Trans>
                      </Label>
                      <Input
                        id={passwordFieldId}
                        name="password"
                        autoComplete={mode === "in" ? "current-password" : "new-password"}
                        value={password}
                        onChange={(e) => updateField(setPassword)(e.target.value)}
                        {...focusProps("password")}
                        placeholder={t`Password`}
                        type="password"
                        required={!useCode}
                        minLength={mode === "up" ? MIN_PASSWORD_LENGTH : undefined}
                        maxLength={MAX_PASSWORD_LENGTH}
                        size="xl"
                        className={fieldClass}
                      />
                      {mode === "in" ? (
                        <div className="mt-2 text-right text-body">
                          <Link
                            to={`/forgot-password${next ? `?next=${encodeURIComponent(next)}` : ""}`}
                            className="font-medium text-foreground"
                          >
                            <Trans>Forgot password?</Trans>
                          </Link>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {error ? (
                    <Notice tone="error" className="mt-3 w-full">
                      {error}
                    </Notice>
                  ) : null}
                  <Button
                    type="submit"
                    size="xl"
                    disabled={pending || (codeStep && code.length < EMAIL_CODE_LENGTH)}
                    className={submitClass}
                  >
                    {pending ? (
                      <Trans>Working…</Trans>
                    ) : codeMode ? (
                      <Trans>Continue</Trans>
                    ) : mode === "in" ? (
                      <Trans>Sign in</Trans>
                    ) : mode === "forgot" ? (
                      <Trans>Send reset link</Trans>
                    ) : (
                      <Trans>Create account</Trans>
                    )}
                  </Button>
                  {mode === "in" && !codeStep ? (
                    <PasskeySignIn
                      autoFillOnly={presented}
                      disabled={pending}
                      className={submitClass}
                      onSignedIn={enterApp}
                      onError={setError}
                    />
                  ) : null}
                  {reset?.demoAccount && mode !== "forgot" && !codeStep ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xl"
                      disabled={pending}
                      className={submitClass}
                      onClick={() => reset.demoAccount && void signInAsDemo(reset.demoAccount)}
                    >
                      <Trans>Sign in with demo account</Trans>
                    </Button>
                  ) : null}
                  {codeStep ? (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      disabled={pending}
                      className="mt-3 text-muted-foreground"
                      onClick={leaveCodeStep}
                    >
                      <Trans>Back</Trans>
                    </Button>
                  ) : null}
                </>
              )}
              {!codeStep && showAccountSwitch ? (
                <AuthAccountSwitch
                  mode={mode}
                  presented={presented}
                  nextQuery={nextQuery}
                  state={location.state}
                />
              ) : null}
            </>
          ) : null}
        </>
      )}
    </AuthFrame>
  );
}

export { AuthFrame, AuthSplitShell, submitClass } from "./auth-frame";
export { PasswordResetPage } from "./password-reset-page";
