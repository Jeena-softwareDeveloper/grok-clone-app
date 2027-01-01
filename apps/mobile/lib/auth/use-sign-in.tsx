import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import { signInProviders } from "@rakazo/contracts";
import {
  authCapabilities,
  authFlow,
  credentialIssue,
  EMAIL_CODE_RESEND_SECONDS,
  initialAuthFlow,
  suggestEmailCorrection,
} from "@rakazo/core";
import { fetchFresh } from "@rakazo/core/query";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { AccessibilityInfo, useWindowDimensions } from "react-native";
import { currentApiBase } from "../api/api";
import { switchAccount } from "../api/api-server";
import { serverHeaders } from "../api/server-headers";
import { parkedAccounts, subscribeParkedAccounts } from "../api/server-sessions";
import { settledSessionToken } from "../api/session";
import { credentialIssueText, errorText } from "../api/user-error";
import { CallKeyboardContext } from "../calls/call-keyboard-context";
import { hasIncomingShare } from "../composer/incoming-share";
import { useMobileTokens } from "../native/native";
import { openMailInbox } from "../platform/open-url";
import { queryClient, rpcQuery } from "../query/query";
import { confirmUnsentSendLoss } from "../thread/send/unsent-send-warning";
import type { PasswordResetCapabilities } from "./api-auth";
import {
  finishEmailLink,
  passwordResetCapabilities,
  requestPasswordReset,
  signIn,
  signUp,
  startEmailLink,
} from "./api-auth";
import { initialAuthMode } from "./auth-routing";
import { continueWithSso } from "./sso";

export function useSignIn() {
  const call = useContext(CallKeyboardContext);
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const wideLayout = width >= 640;
  const compact = height < 720;
  const { mode: requestedMode, code: handedCode } = useLocalSearchParams<{
    mode?: string | string[];
    code?: string | string[];
  }>();
  const [flow, dispatch] = useReducer(
    authFlow<PasswordResetCapabilities>,
    initialAuthMode(requestedMode),
    initialAuthFlow<PasswordResetCapabilities>,
  );
  const { mode } = flow;
  const reset = authCapabilities(flow);
  const capabilityError = flow.capabilities.status === "failed";
  const emailStep = flow.step === "email";
  const resetSent = flow.step === "sent";
  const [email, setEmail] = useState("");
  const [emailBlurred, setEmailBlurred] = useState(false);
  const [warnedEmail, setWarnedEmail] = useState<string | null>(null);
  const emailSuggestion = mode === "up" ? suggestEmailCorrection(email) : null;
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [apiBase, setApiBase] = useState(() => currentApiBase());
  const [resendSeconds, setResendSeconds] = useState(0);
  // Adding an account parks the one in use; until another signs in, it is one tap away.
  const parked = useSyncExternalStore(subscribeParkedAccounts, parkedAccounts);
  const returnTo = parked.find((account) => account.apiBase === apiBase);

  useEffect(() => {
    setPasswordVisible(false);
  }, [mode, apiBase]);

  useFocusEffect(
    useCallback(() => {
      setApiBase(currentApiBase());
    }, []),
  );

  // A switch on the Server screen can bring back a session kept for the server chosen.
  useEffect(() => {
    let active = true;
    void settledSessionToken().then((token) => {
      if (!active) return;
      setHasSession(Boolean(token));
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [apiBase]);

  useEffect(() => {
    let active = true;
    dispatch({ type: "load" });
    void passwordResetCapabilities()
      .then((capabilities) => {
        if (!active) return;
        dispatch({
          type: "loaded",
          capabilities,
          emailFirst: Boolean(capabilities.passwordAuth && capabilities.emailCode),
        });
        // A link to sign up lands on sign-in when this app cannot create accounts.
        if (
          !capabilities.passwordAuth ||
          (capabilities.registrationOpen === false && initialAuthMode(requestedMode) === "up")
        )
          dispatch({ type: "switchMode", mode: "in" });
      })
      .catch(() => {
        if (active) dispatch({ type: "loadFailed" });
      });
    return () => {
      active = false;
    };
  }, [apiBase, flow.attempt]);

  useEffect(() => {
    if (flow.step === "sent" || flow.step === "code") {
      AccessibilityInfo.announceForAccessibility(t`Check your email`);
    }
  }, [flow.step, t]);

  // The app sells nothing: an account is made, and a plan paid, on the website the email link
  // opens. Another sign-in would end in the app with no way to pay, so email is the only choice.
  const emailOnly = Boolean(reset?.passwordAuth && reset.emailCode);
  const listed = reset && !emailOnly ? signInProviders(reset) : [];
  // The chooser always offers Google, even when this server has not loaded its keys yet.
  const providers =
    !reset || emailOnly || listed.some((provider) => provider.id === "google")
      ? listed
      : [{ id: "google", name: "Google" }, ...listed];
  const codeFlow = Boolean(reset?.passwordAuth && reset.emailCode && mode !== "forgot");
  // A blank password asks for an emailed code, so code-only accounts need no toggle.
  const codeStep = codeFlow && flow.step === "code";
  useTimeout(
    () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
    ready && !hasSession && codeStep && resendSeconds > 0 ? 1000 : null,
    resendSeconds,
  );
  const usingCode = codeFlow && (codeStep || !password);
  const capabilitiesLoading = !reset && !capabilityError;
  const chooser = Boolean(reset?.passwordAuth && !emailStep && mode !== "forgot" && !codeStep);
  const presented = Boolean(reset?.passwordAuth && mode !== "forgot" && !codeStep && !resetSent);
  const showWelcomeHero =
    chooser ||
    (capabilitiesLoading && !emailStep && !codeStep && mode !== "forgot" && !resetSent) ||
    (capabilityError && !emailStep && !codeStep && mode !== "forgot" && !resetSent);
  const otpScreen = Boolean(codeFlow && !chooser && !resetSent && mode !== "forgot");
  // The first screen of an email-only server: the welcome graphic with the email field beneath it.
  const landing = otpScreen && !codeStep;

  // The website hands a code back through `jeenora://sign-in` once the person is signed in and
  // has a plan; only a link this device asked for is accepted.
  const linkCode = Array.isArray(handedCode) ? handedCode[0] : handedCode;
  const finishing = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!linkCode || !ready || hasSession || finishing.current === linkCode) return;
    finishing.current = linkCode;
    router.setParams({ code: undefined });
    setPending(true);
    setError(null);
    void (async () => {
      try {
        if (!(await confirmUnsentSendLoss("sign-in"))) return;
        if (await finishEmailLink(linkCode)) await openApp();
      } catch (err) {
        setError(errorText(err, t`Could not continue`));
      } finally {
        setPending(false);
      }
    })();
  }, [linkCode, ready, hasSession, router, t]);

  async function submit() {
    if (pending || codeStep || !reset?.passwordAuth) return;
    const issue = credentialIssue({
      email,
      password: mode === "forgot" || usingCode ? undefined : password,
    });
    if (issue) {
      setError(credentialIssueText(issue));
      return;
    }
    if (emailSuggestion && warnedEmail !== email) {
      setWarnedEmail(email);
      setEmailBlurred(true);
      AccessibilityInfo.announceForAccessibility(
        t`Did you mean ${ph({ email: emailSuggestion })}?`,
      );
      return;
    }
    setPending(true);
    setError(null);
    try {
      if (mode === "forgot") {
        if (!reset?.passwordReset || !reset.resetUrl) {
          throw new Error(t`Password recovery is not configured for this server`);
        }
        await requestPasswordReset(email.trim(), reset.resetUrl);
        dispatch({ type: "emailSent" });
        return;
      }
      if (usingCode) {
        const sentFrom = apiBase;
        await startEmailLink(email.trim());
        if (currentApiBase() !== sentFrom) return;
        setResendSeconds(EMAIL_CODE_RESEND_SECONDS);
        dispatch({ type: "codeSent" });
        return;
      }
      // Everything past this point saves new credentials, which deletes the unsent
      // queue a server-rejected session kept; ask first, like a sign-out does.
      if (!(await confirmUnsentSendLoss("sign-in"))) return;
      if (mode === "up") {
        const trimmedEmail = email.trim();
        const result = await signUp(trimmedEmail, password, trimmedEmail.split("@")[0] || "User");
        if (result.verificationRequired) {
          dispatch({ type: "emailSent" });
          return;
        }
      } else {
        await signIn(email.trim(), password);
      }
      await openApp();
    } catch (err) {
      setError(errorText(err, t`Could not continue`));
    } finally {
      setPending(false);
    }
  }

  function openMailApp() {
    // Some devices have no mail app; the link is in the email either way.
    setError(null);
    void openMailInbox().catch((err) => setError(errorText(err, t`Could not continue`)));
  }

  async function resendLink() {
    if (pending || !codeStep || resendSeconds > 0 || !reset?.passwordAuth) return;
    setPending(true);
    setError(null);
    try {
      const sentFrom = apiBase;
      await startEmailLink(email.trim());
      if (currentApiBase() !== sentFrom) return;
      setResendSeconds(EMAIL_CODE_RESEND_SECONDS);
    } catch (err) {
      setError(errorText(err, t`Could not continue`));
    } finally {
      setPending(false);
    }
  }

  // Any sign-in can create the account (a code, SSO), so ask the server rather than the form.
  async function openApp() {
    if (hasIncomingShare()) return router.replace("/share");
    const me = await bestEffort(
      "read the signed-in account",
      fetchFresh(queryClient, rpcQuery("me")),
    );
    router.replace(me?.needsSignupSurvey ? "/signup-survey" : "/");
  }

  function startProvider(provider: (typeof providers)[number]) {
    return externalSignIn(() => continueWithSso("sign-in", provider.id));
  }

  async function externalSignIn(run: () => Promise<boolean>) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      // External sign-ins save credentials too, so the kept queue gets the same question;
      // pending is already set, so the wait for the queue check cannot double-open it.
      if (!(await confirmUnsentSendLoss("sign-in"))) return;
      if (await run()) await openApp();
    } catch (err) {
      setError(errorText(err, t`Could not continue`));
    } finally {
      setPending(false);
    }
  }

  async function returnToAccount() {
    if (pending || !returnTo) return;
    // A session the server rejected keeps its unsent messages until another one starts.
    if (!(await confirmUnsentSendLoss("account-switch"))) return;
    setPending(true);
    setError(null);
    try {
      const switched = await switchAccount(
        { apiBase, headers: serverHeaders(apiBase) },
        returnTo.userId,
      );
      if (!switched.ok) setError(switched.error);
      else if (await settledSessionToken()) await openApp();
      else setError(t`Could not continue`);
    } finally {
      setPending(false);
    }
  }

  // Inside the card, fields take the page color: the muted fill matches the card.
  const fieldBackground = presented ? tokens.background : tokens.muted;

  return {
    handedCode,
    requestedMode,
    height,
    width,
    mode,
    t,
    apiBase,
    call,
    capabilitiesLoading,
    capabilityError,
    chooser,
    codeFlow,
    codeStep,
    compact,
    dispatch,
    email,
    emailBlurred,
    emailOnly,
    emailStep,
    emailSuggestion,
    error,
    externalSignIn,
    fieldBackground,
    finishing,
    flow,
    hasSession,
    landing,
    linkCode,
    openApp,
    openMailApp,
    otpScreen,
    parked,
    password,
    passwordVisible,
    pending,
    presented,
    providers,
    ready,
    resendLink,
    resendSeconds,
    reset,
    resetSent,
    returnTo,
    returnToAccount,
    router,
    setApiBase,
    setEmail,
    setEmailBlurred,
    setError,
    setHasSession,
    setPassword,
    setPasswordVisible,
    setPending,
    setReady,
    setResendSeconds,
    setWarnedEmail,
    showWelcomeHero,
    startProvider,
    submit,
    tokens,
    usingCode,
    warnedEmail,
    wideLayout,
  };
}
