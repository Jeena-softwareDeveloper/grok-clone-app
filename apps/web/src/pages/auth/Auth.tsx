import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import { signInProviders } from "@rakazo/contracts";
import type { AuthMode } from "@rakazo/core";
import {
  authCapabilities,
  authFlow,
  credentialIssue,
  EMAIL_CODE_RESEND_SECONDS,
  formatEmailCodeCountdown,
  initialAuthFlow,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  signupRequiresEmailVerification,
  suggestEmailCorrection,
} from "@rakazo/core";
import type { MascotEmotion } from "@rakazo/ui-web";
import { Button, Field, FieldGroup, FieldLabel, Input, JeenoraEmblem, Label } from "@rakazo/ui-web";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Mail,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { useEffect, useReducer, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AuthAccountSwitch, EmailTypoHint } from "../../components/account/AuthAccountSwitch";
import { EMAIL_CODE_LENGTH, EmailCodeInput } from "../../components/account/EmailCodeInput";
import { PasskeySignIn, usePasskeySignIn } from "../../components/account/PasskeySignIn";
import { SocialSignInButtons } from "../../components/account/SocialSignInButtons";
import {
  resolveAuthMascot,
  resolveResetMascot,
  TalkingMascot,
} from "../../components/account/TalkingMascot";
import { WelcomeHubHero } from "../../components/account/WelcomeHubHero";
import { LegalLinks } from "../../components/legal/LegalLinks";
import { WindowChrome } from "../../components/WindowChrome";
import { cancelAddingAccount } from "../../lib/auth/account-switching";
import { authClient } from "../../lib/auth/auth";
import type { AuthCapabilities } from "../../lib/auth/auth-capabilities";
import { fetchAuthCapabilities, fetchEmailSignInMethod } from "../../lib/auth/auth-capabilities";
import {
  readFirstAccountSetupToken,
  storeFirstAccountSetupToken,
  submitFirstAccount,
} from "../../lib/auth/first-account-token";
import { newAccountDestination, signInNext } from "../../lib/auth/sign-in-next";
import { holdSsoAutoStart, ssoAutoStartAllowed } from "../../lib/auth/sso-auto-start";
import { runSsoFlow } from "../../lib/auth/sso-flow";
import { clearComposerDrafts } from "../../lib/composer/composer-draft";
import { desktopBridge, windowChromeKind } from "../../lib/platform/desktop";
import { clearSpaceSelection } from "../../lib/query/rpc";
import { authErrorText, credentialIssueText } from "../../lib/query/user-error";
import { PasswordResetUnavailable } from "./PasswordResetUnavailable";

const fieldClass = "mt-2";
export const submitClass = "mt-3 w-full";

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
  const { t } = useLingui();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const chooserPath = at ?? (mode === "up" ? "/sign-up" : "/sign-in");
  const emailStep = location.pathname === `${chooserPath}/email`;
  const next = signInNext(searchParams.get("next"));
  // Switching between sign-in and sign-up keeps where the person was going; a form shown in place
  // of sign-in also keeps the rest of its own address, such as a page app's Space.
  const kept = new URLSearchParams(at ? searchParams : undefined);
  kept.delete("error");
  if (next) kept.set("next", next);
  const nextQuery = kept.toString() ? `?${kept}` : "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [focusedField, setFocusedField] = useState<"name" | "email" | "password" | "code" | null>(
    null,
  );
  const [errorReactionCount, setErrorReactionCount] = useState(0);
  const [mascotErrorAck, setMascotErrorAck] = useState(false);
  const setupPage = mode !== "forgot" && !at;
  const fragmentSetupToken = setupPage
    ? new URLSearchParams(location.hash.slice(1)).get("setup")
    : null;
  const [capturedSetupToken, setCapturedSetupToken] = useState(readFirstAccountSetupToken);
  const setupToken = fragmentSetupToken ?? capturedSetupToken;
  const [emailBlurred, setEmailBlurred] = useState(false);
  const [warnedEmail, setWarnedEmail] = useState<string | null>(null);
  const [error, setErrorState] = useState<string | null>(() => {
    const code = searchParams.get("error");
    if (!code) return null;
    return authErrorText({ code }, t`Could not continue`);
  });
  function setError(message: string | null) {
    setErrorState(message);
    if (message) {
      setMascotErrorAck(false);
      setErrorReactionCount((count) => count + 1);
    }
  }
  const [pending, setPending] = useState(false);
  const entering = useRef(false);
  const passkey = usePasskeySignIn({ onSignedIn: enterApp, onError: setError });
  // The mode comes from the route here, so the flow's own mode stays as it started.
  const [flow, dispatch] = useReducer(
    authFlow<AuthCapabilities>,
    mode,
    initialAuthFlow<AuthCapabilities>,
  );
  // Signup triggers a session refresh that remounts the anonymous auth page.
  const sent = flow.step === "sent" || searchParams.get("verify") === "email";
  const reset = authCapabilities(flow);
  const firstAccountCreated = mode === "in" && location.state?.firstAccountCreated === true;
  const firstAccountSetup = setupPage && !firstAccountCreated && reset?.firstAccountSetup === true;
  const setupClosed = firstAccountCreated || (reset !== null && reset.firstAccountSetup !== true);
  const emailSuggestion = mode === "up" || firstAccountSetup ? suggestEmailCorrection(email) : null;
  useEffect(() => {
    if (setupClosed && capturedSetupToken) {
      storeFirstAccountSetupToken(null);
      setCapturedSetupToken(null);
    }
    if (!fragmentSetupToken) return;
    if (!setupClosed) {
      storeFirstAccountSetupToken(fragmentSetupToken);
      setCapturedSetupToken(fragmentSetupToken);
      setError(null);
    }
    navigate(
      { pathname: location.pathname, search: location.search, hash: "" },
      { replace: true, state: location.state },
    );
  }, [
    capturedSetupToken,
    fragmentSetupToken,
    location.pathname,
    location.search,
    location.state,
    navigate,
    setupClosed,
  ]);
  const showAccountSwitch = mode !== "in" || reset?.registrationOpen !== false;
  const resetUnavailable =
    mode === "forgot" && Boolean(reset && (!reset.passwordReset || !reset.resetUrl));
  const capabilityError = flow.capabilities.status === "failed";
  const [code, setCode] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [passwordStep, setPasswordStep] = useState(false);
  const useCode =
    Boolean(reset?.passwordAuth && reset.emailCode) && mode !== "forgot" && !firstAccountSetup;
  // A blank password asks for an emailed code, so code-only accounts need no toggle.
  const codeMode = useCode && !passwordStep && !password;
  const codeStep = useCode && !passwordStep && flow.step === "code";
  useTimeout(
    () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
    codeStep && resendSeconds > 0 ? 1000 : null,
    resendSeconds,
  );
  const providers = reset ? signInProviders(reset) : [];
  const chooser = Boolean(
    reset?.passwordAuth &&
      !firstAccountSetup &&
      !emailStep &&
      mode !== "forgot" &&
      !codeStep &&
      !sent,
  );
  // The chooser and the email step share a card; first-account setup keeps its own form.
  const presented = Boolean(
    reset?.passwordAuth && !firstAccountSetup && mode !== "forgot" && !sent && !codeStep,
  );
  const otpScreen = useCode && !chooser && !sent;
  const googleProvider = providers.find((item) => item.id === "google");
  const passwordFieldId = mode === "in" ? "current-password" : "new-password";
  const title =
    sent || codeStep ? (
      <Trans>Check your email</Trans>
    ) : presented && mode === "in" ? (
      <Trans>Welcome back</Trans>
    ) : mode === "in" ? (
      <Trans>Sign in to Jeenora Desk</Trans>
    ) : mode === "up" ? (
      <Trans>Create your account</Trans>
    ) : (
      <Trans>Reset your password</Trans>
    );

  useEffect(() => {
    dispatch({ type: "load" });
    let active = true;
    void fetchAuthCapabilities()
      .then((capabilities) => {
        if (active) dispatch({ type: "loaded", capabilities });
      })
      .catch(() => {
        if (active) dispatch({ type: "loadFailed" });
      });
    return () => {
      // Do not abort on unmount: a guard redirect that bounces through this
      // page only mounts it for a render or two, and the cancelled fetch then
      // surfaces as a failed request. `active` drops the result; the request
      // keeps its own time bound.
      active = false;
    };
  }, [mode, flow.attempt]);

  // A server whose only way in is one provider starts it at once, on sign-up too since a first
  // visit lands there, but never after the provider sent back an error. Desktop keeps the click,
  // as its sign-in opens a window.
  const onlyProvider =
    (mode === "in" || (mode === "up" && reset?.registrationOpen !== false)) &&
    reset &&
    !reset.passwordAuth &&
    providers.length === 1 &&
    (!reset.sso || reset.sso.availability === "available") &&
    !searchParams.has("error") &&
    !desktopBridge()
      ? providers[0]?.id
      : undefined;
  useEffect(() => {
    // The hold also keeps this from starting twice; when it cannot be saved, nothing starts.
    if (onlyProvider && ssoAutoStartAllowed() && holdSsoAutoStart()) {
      void signInWithProvider(onlyProvider);
    }
  }, [onlyProvider]);

  function updateEmail(value: string) {
    setEmail(value);
    setPasswordStep(false);
    setEmailBlurred(false);
    setMascotErrorAck(true);
  }
  const updateField = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setMascotErrorAck(true);
  };

  function clearSetupToken() {
    storeFirstAccountSetupToken(null);
    setCapturedSetupToken(null);
  }

  function goToSetupSignIn(accountCreated: boolean) {
    setPassword("");
    navigate(`/sign-in${nextQuery}`, {
      replace: true,
      state: { firstAccountCreated: accountCreated },
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reset?.passwordAuth) return;
    if (codeStep) {
      // An unfinished code would spend one of the code's three attempts.
      if (code.length === EMAIL_CODE_LENGTH) await verifyCode(code);
      return;
    }
    const issue = credentialIssue({
      email,
      password: mode === "forgot" || codeMode ? undefined : password,
    });
    if (issue) {
      setError(credentialIssueText(issue));
      return;
    }
    if (emailSuggestion && warnedEmail !== email) {
      setWarnedEmail(email);
      setEmailBlurred(true);
      return;
    }
    setPending(true);
    setError(null);
    let setupAccountCreated = false;
    try {
      if (firstAccountSetup) {
        if (!setupToken) return;
        const setupResult = await submitFirstAccount(email, password, setupToken);
        if (setupResult.status === "conflict") {
          clearSetupToken();
          dispatch({ type: "loaded", capabilities: { ...reset, firstAccountSetup: false } });
          goToSetupSignIn(false);
          return;
        }
        if (setupResult.status === "forbidden") {
          clearSetupToken();
          setPassword("");
          setError(t`This setup link is invalid or expired.`);
          return;
        }
        if (setupResult.status === "error") {
          setError(
            setupResult.httpStatus === 429
              ? t`Setup is busy. Try again shortly.`
              : authErrorText(setupResult.problem, t`Could not create your account`),
          );
          return;
        }
        setupAccountCreated = true;
        storeFirstAccountSetupToken(null);
        const result = await authClient.signIn.email({ email: email.trim(), password });
        setCapturedSetupToken(null);
        if (result.error) {
          goToSetupSignIn(true);
          return;
        }
        enterApp();
        return;
      }
      if (mode === "forgot") {
        if (!reset?.passwordReset || !reset.resetUrl) {
          setError(t`Password recovery is not configured for this server`);
          return;
        }
        const result = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: reset.resetUrl,
        });
        if (result.error) {
          setError(authErrorText(result.error, t`Could not send reset email`));
          return;
        }
        dispatch({ type: "emailSent" });
        return;
      }
      const trimmedEmail = email.trim();
      if (codeMode) {
        const method = await fetchEmailSignInMethod(trimmedEmail);
        if (method === "password") {
          setPassword("");
          setPasswordStep(true);
          return;
        }
        const request = await authClient.emailOtp.sendVerificationOtp({
          email: trimmedEmail,
          type: "sign-in",
        });
        if (request.error) {
          setError(authErrorText(request.error, t`Could not continue`));
          return;
        }
        setCode("");
        setResendSeconds(EMAIL_CODE_RESEND_SECONDS);
        dispatch({ type: "codeSent" });
        return;
      }
      const result =
        mode === "up" && !passwordStep
          ? await authClient.signUp.email({
              email: trimmedEmail,
              password,
              name: trimmedEmail.split("@")[0] || "User",
            })
          : await authClient.signIn.email({ email: trimmedEmail, password });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not continue`));
        return;
      }
      if (mode === "up" && signupRequiresEmailVerification(result.data)) {
        setSearchParams({ verify: "email", ...(next ? { next } : {}) });
        return;
      }
      enterApp();
    } catch {
      if (setupAccountCreated) {
        clearSetupToken();
        goToSetupSignIn(true);
      } else {
        setError(t`Could not reach the server`);
      }
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  async function verifyCode(otp: string) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const trimmedEmail = email.trim();
      const result = await authClient.signIn.emailOtp({
        email: trimmedEmail,
        otp,
        // Only used when this creates the account.
        name: mode === "up" ? trimmedEmail.split("@")[0] || "User" : undefined,
      });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not continue`));
        setCode("");
        return;
      }
      enterApp();
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  function enterApp() {
    clearSpaceSelection();
    // Another account signed in: the one left keeps no drafts here, as switching does.
    if (addingAccount) clearComposerDrafts();
    // The routes move a signed-in user on once the session refetch lands. Navigating
    // first beats it, so the guards bounce through sign-in and the shell.
    entering.current = true;
    setPending(true);
  }

  async function signInAsDemo(account: { email: string; password: string }) {
    setPending(true);
    setError(null);
    try {
      const result = await authClient.signIn.email(account);
      if (result.error) {
        setError(authErrorText(result.error, t`Could not continue`));
        return;
      }
      // Sign-up sends a signed-in user to new-account onboarding; the demo account already exists.
      if (mode === "up") navigate(`/sign-in${nextQuery}`, { replace: true });
      enterApp();
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  function leaveCodeStep() {
    dispatch({ type: "back" });
    setPasswordStep(false);
    setPassword("");
    setCode("");
    setResendSeconds(0);
    setError(null);
  }

  async function resendCode() {
    if (pending || !codeStep || resendSeconds > 0) return;
    setPending(true);
    setError(null);
    try {
      const request = await authClient.emailOtp.sendVerificationOtp({
        email: email.trim(),
        type: "sign-in",
      });
      if (request.error) {
        setError(authErrorText(request.error, t`Could not continue`));
        return;
      }
      setCode("");
      setResendSeconds(EMAIL_CODE_RESEND_SECONDS);
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      setPending(false);
    }
  }

  async function signInWithProvider(provider: string) {
    setError(null);
    try {
      const result = await runSsoFlow(
        (disableRedirect, callbackURL) =>
          authClient.signIn.social({
            disableRedirect,
            provider,
            newUserCallbackURL: callbackURL(newAccountDestination(next)),
            callbackURL: callbackURL(next ?? "/app"),
            errorCallbackURL: callbackURL(at ? `${at}${nextQuery}` : "/sign-in"),
          }),
        ["/app", "/onboarding", "/integrations/setup", "/sign-in", ...(next ? [next] : [])],
      );
      if (result.error) setError(authErrorText(result.error, t`Could not continue`));
    } catch {
      setError(t`Could not continue`);
    }
  }

  const emailTypoHint = (
    <EmailTypoHint suggestion={emailSuggestion} visible={emailBlurred} onAccept={updateEmail} />
  );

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
  if (firstAccountSetup) {
    const setupError = error ? (
      <p role="alert" className="mt-3 text-body-sm text-destructive">
        {error}
      </p>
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
            <h1 className="mt-5 text-balance text-display font-bold tracking-tight text-foreground">
              {mode === "up" ? <Trans>Create your account</Trans> : <Trans>Welcome back</Trans>}
            </h1>
            <p className="mt-2 text-body text-muted-foreground">
              {mode === "up" ? (
                <Trans>Start your workspace with Google or an instant email code.</Trans>
              ) : (
                <Trans>Sign in to continue to your workspace.</Trans>
              )}
            </p>
          </div>

          <div className="my-auto py-4 sm:py-7">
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
              <p role="alert" className="mt-4 text-center text-body-sm text-destructive">
                {error}
              </p>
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
              <h1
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
              </h1>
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
                  <Trans>Instant OTP · No password needed</Trans>
                </p>
              </div>
            )}

            {error ? (
              <p role="alert" className="mt-3 w-full text-center text-body-sm text-destructive">
                {error}
              </p>
            ) : null}

            <Button
              type="submit"
              size="xl"
              disabled={pending || (codeStep && code.length < EMAIL_CODE_LENGTH)}
              className="mt-5 h-12 w-full rounded-full bg-primary text-body-lg font-semibold text-primary-foreground shadow-none hover:bg-primary/90"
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
                className="mt-3 h-12 w-full rounded-full shadow-none"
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
      {firstAccountCreated ? (
        <p role="status" className="mb-4 text-center text-body text-muted-foreground">
          <Trans>Your account was created.</Trans>
        </p>
      ) : null}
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
            <p
              role="alert"
              className="mx-auto mt-4 w-full max-w-sm text-center text-body-sm text-destructive"
            >
              {error}
            </p>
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
                <p
                  role="alert"
                  className="mx-auto mt-4 w-full max-w-sm text-center text-body-sm text-destructive"
                >
                  {error}
                </p>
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
                    <p role="alert" className="mt-3 w-full text-body text-destructive">
                      {error}
                    </p>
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

function AuthSplitShell({
  hideShowcaseOnMobile,
  children,
}: {
  hideShowcaseOnMobile: boolean;
  children: React.ReactNode;
}) {
  const desktop = desktopBridge();
  const server = desktop?.server;
  const hasWindowChrome = windowChromeKind(desktop) !== "none";
  return (
    <div
      className="flex min-h-dvh w-full flex-col bg-background text-foreground"
      data-rakazo-surface="auth"
    >
      {hasWindowChrome ? (
        <div className="app-drag flex items-center gap-2 px-5 py-[18px]">
          <WindowChrome />
        </div>
      ) : null}
      <div className="grid w-full flex-1 grid-cols-1 md:grid-cols-2">
        <div
          className={`${
            hideShowcaseOnMobile ? "hidden md:flex" : "flex"
          } flex-col items-center justify-center bg-background px-4 py-4 md:border-r md:border-border/70 md:px-10 md:py-8 lg:px-16`}
        >
          <WelcomeHubHero />
        </div>
        <div className="flex w-full flex-1 flex-col items-center justify-center p-0 sm:p-6 md:p-10 lg:p-14">
          {children}
        </div>
      </div>
      {server ? (
        <div className="flex justify-center pb-5">
          <Button type="button" variant="text" size="sm" onClick={() => void server.change()}>
            <Trans>Change server</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function AuthFrame({
  title,
  surface = false,
  leading,
  emotion = "idle",
  mascotMessage,
  mascotSize = 140,
  mascotIntroKey,
  mascotReactionKey,
  onSubmit,
  children,
}: {
  title: React.ReactNode;
  surface?: boolean;
  leading?: React.ReactNode;
  emotion?: MascotEmotion;
  mascotMessage?: string | null;
  mascotSize?: number;
  mascotIntroKey?: string;
  mascotReactionKey?: string | number;
  onSubmit: (event: React.FormEvent) => void;
  children: React.ReactNode;
}) {
  const desktop = desktopBridge();
  const server = desktop?.server;
  const hasWindowChrome = windowChromeKind(desktop) !== "none";
  return (
    <div
      className="flex min-h-dvh w-full flex-col bg-background text-foreground"
      data-rakazo-surface="auth"
    >
      {hasWindowChrome ? (
        <div className="app-drag flex items-center gap-2 px-5 py-[18px]">
          <WindowChrome />
        </div>
      ) : null}
      <div className="flex flex-1 items-center justify-center px-6 py-8 md:px-10 md:pb-16">
        <div className="mx-auto grid w-full max-w-[960px] grid-cols-1 items-center gap-8 md:grid-cols-2 md:gap-12">
          <div className="order-1 flex min-h-[240px] items-center justify-center px-4 pt-20 pb-6 md:order-2 md:min-h-[380px] md:px-8 md:pt-14">
            <TalkingMascot
              size={mascotSize}
              emotion={emotion}
              message={mascotMessage}
              introKey={mascotIntroKey}
              reactionKey={mascotReactionKey}
            />
          </div>
          <form
            onSubmit={onSubmit}
            className={
              surface
                ? "order-2 mx-auto flex w-full max-w-[440px] flex-col rounded-3xl border border-border bg-card px-8 pt-8 pb-9 shadow-sm md:order-1"
                : "order-2 mx-auto flex w-full max-w-[420px] flex-col items-center md:order-1"
            }
          >
            {leading ? <div className="mb-4 self-start">{leading}</div> : null}
            <h1
              aria-live="polite"
              className={
                surface
                  ? "mb-6 text-balance text-center text-display font-medium tracking-tight"
                  : "mb-7 text-balance text-center text-display font-medium tracking-tight"
              }
            >
              {title}
            </h1>
            {children}
          </form>
        </div>
      </div>
      {server ? (
        <div className="flex justify-center pb-6">
          <Button type="button" variant="text" size="sm" onClick={() => void server.change()}>
            <Trans>Change server</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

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
            <p role="alert" className="mt-3 w-full text-body text-destructive">
              {error}
            </p>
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
