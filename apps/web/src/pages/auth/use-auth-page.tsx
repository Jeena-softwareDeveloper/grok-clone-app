import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import { signInProviders } from "@rakazo/contracts";
import type { AuthMode } from "@rakazo/core";
import {
  authCapabilities,
  authFlow,
  credentialIssue,
  EMAIL_CODE_RESEND_SECONDS,
  initialAuthFlow,
  signupRequiresEmailVerification,
  suggestEmailCorrection,
} from "@rakazo/core";
import { useEffect, useReducer, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { EmailTypoHint } from "../../components/account/AuthAccountSwitch";
import { EMAIL_CODE_LENGTH } from "../../components/account/EmailCodeInput";
import { usePasskeySignIn } from "../../components/account/PasskeySignIn";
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
import { desktopBridge } from "../../lib/platform/desktop";
import { clearSpaceSelection } from "../../lib/query/rpc";
import { authErrorText, credentialIssueText } from "../../lib/query/user-error";

const fieldClass = "mt-2";

export function useAuthPage({
  mode,
  at,
  addingAccount = false,
}: {
  mode: AuthMode;
  at?: string;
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
  const listed = reset ? signInProviders(reset) : [];
  // The chooser always offers Google, even when this server has not loaded its keys yet.
  const providers =
    !reset || listed.some((provider) => provider.id === "google")
      ? listed
      : [{ id: "google", name: "Google" }, ...listed];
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

  return {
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
  };
}
