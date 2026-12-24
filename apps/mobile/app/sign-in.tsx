import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import { signInProviders } from "@rakazo/contracts";
import {
  authCapabilities,
  authFlow,
  credentialIssue,
  EMAIL_CODE_RESEND_SECONDS,
  formatEmailCodeCountdown,
  initialAuthFlow,
  MAX_PASSWORD_LENGTH,
  PASSWORD_RULES,
  suggestEmailCorrection,
} from "@rakazo/core";
import { fetchFresh } from "@rakazo/core/query";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableWithoutFeedback,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { WelcomeHubHero } from "../components/auth/welcome-hub-hero";
import { LegalLinks } from "../components/legal/legal-links";
import { NativeActionButton } from "../components/native/native-action-button";
import { SocialSignInButtons } from "../components/settings/social-sign-in-buttons";
import { AppMark } from "../components/ui/app-mark";
import { currentApiBase } from "../lib/api/api";
import { switchAccount } from "../lib/api/api-server";
import { serverHeaders } from "../lib/api/server-headers";
import { parkedAccounts, subscribeParkedAccounts } from "../lib/api/server-sessions";
import { settledSessionToken } from "../lib/api/session";
import { credentialIssueText, errorText } from "../lib/api/user-error";
import type { PasswordResetCapabilities } from "../lib/auth/api-auth";
import {
  passwordResetCapabilities,
  requestPasswordReset,
  sendSignInCode,
  signIn,
  signInWithCode,
  signUp,
} from "../lib/auth/api-auth";
import { initialAuthMode } from "../lib/auth/auth-routing";
import { continueWithSso } from "../lib/auth/sso";
import { CallKeyboardContext } from "../lib/calls/call-keyboard-context";
import { hasIncomingShare } from "../lib/composer/incoming-share";
import { FORM_COLUMN_WIDTH } from "../lib/layout/adaptive-layout";
import { useMobileTokens } from "../lib/native/native";
import { queryClient, rpcQuery } from "../lib/query/query";
import { confirmUnsentSendLoss } from "../lib/thread/send/unsent-send-warning";

const CODE_LENGTH = 6;

export default function SignIn() {
  const call = useContext(CallKeyboardContext);
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const wideLayout = width >= 640;
  const compact = height < 720;
  const narrow = width < 380;
  const { mode: requestedMode } = useLocalSearchParams<{ mode?: string | string[] }>();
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
  const [code, setCode] = useState("");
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
    setCode("");
    void passwordResetCapabilities()
      .then((capabilities) => {
        if (!active) return;
        dispatch({ type: "loaded", capabilities });
        if (!capabilities.passwordAuth) dispatch({ type: "switchMode", mode: "in" });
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

  const providers = reset ? signInProviders(reset) : [];
  const codeFlow = Boolean(reset?.passwordAuth && reset.emailCode && mode !== "forgot");
  // A blank password asks for an emailed code, so code-only accounts need no toggle.
  const codeStep = codeFlow && flow.step === "code";
  useTimeout(
    () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
    ready && !hasSession && codeStep && resendSeconds > 0 ? 1000 : null,
    resendSeconds,
  );

  if (!ready) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: tokens.background,
          justifyContent: "center",
          padding: 24,
        }}
      >
        <ActivityIndicator color={tokens.mutedForeground} accessibilityLabel={t`Loading…`} />
      </View>
    );
  }
  if (hasSession) return <Redirect href={hasIncomingShare() ? "/share" : "/"} />;

  const usingCode = codeFlow && (codeStep || !password);
  const capabilitiesLoading = !reset && !capabilityError;
  const chooser = Boolean(reset?.passwordAuth && !emailStep && mode !== "forgot" && !codeStep);
  const presented = Boolean(reset?.passwordAuth && mode !== "forgot" && !codeStep && !resetSent);
  const showWelcomeHero =
    chooser ||
    (capabilitiesLoading && !emailStep && !codeStep && mode !== "forgot" && !resetSent) ||
    (capabilityError && !emailStep && !codeStep && mode !== "forgot" && !resetSent);
  const otpScreen = Boolean(codeFlow && !chooser && !resetSent && mode !== "forgot");
  const googleProvider = providers.find((item) => item.id === "google");

  async function submit(enteredCode = code) {
    if (pending || !reset?.passwordAuth) return;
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
    // An unfinished code would spend one of the code's three attempts.
    if (codeStep && enteredCode.length !== CODE_LENGTH) return;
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
      if (usingCode && !codeStep) {
        const sentFrom = apiBase;
        await sendSignInCode(email.trim());
        if (currentApiBase() !== sentFrom) return;
        setCode("");
        setResendSeconds(EMAIL_CODE_RESEND_SECONDS);
        dispatch({ type: "codeSent" });
        return;
      }
      // Everything past this point saves new credentials, which deletes the unsent
      // queue a server-rejected session kept; ask first, like a sign-out does.
      if (!(await confirmUnsentSendLoss("sign-in"))) return;
      if (usingCode) {
        const trimmedEmail = email.trim();
        await signInWithCode(
          trimmedEmail,
          enteredCode,
          // Only used when this creates the account.
          mode === "up" ? trimmedEmail.split("@")[0] || "User" : undefined,
        );
      } else if (mode === "up") {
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

  async function resendCode() {
    if (pending || !codeStep || resendSeconds > 0 || !reset?.passwordAuth) return;
    setPending(true);
    setError(null);
    try {
      const sentFrom = apiBase;
      await sendSignInCode(email.trim());
      if (currentApiBase() !== sentFrom) return;
      setCode("");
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
    const me = await fetchFresh(queryClient, rpcQuery("me")).catch(() => null);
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

  return (
    <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: tokens.background }}>
      <KeyboardAvoidingView
        enabled={!call}
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <View style={{ flex: 1 }}>
            <ScrollView
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: "center",
                width: "100%",
                maxWidth: wideLayout ? FORM_COLUMN_WIDTH : undefined,
                alignSelf: "center",
                paddingHorizontal: wideLayout ? 24 : 20,
                paddingVertical: otpScreen ? 12 : showWelcomeHero ? 12 : 16,
              }}
              keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
              keyboardShouldPersistTaps="handled"
            >
              {otpScreen ? (
                <View style={{ flex: 1, justifyContent: "space-between" }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t`Back`}
                      disabled={pending}
                      hitSlop={8}
                      onPress={() => {
                        setError(null);
                        if (codeStep) setCode("");
                        dispatch({ type: "back" });
                      }}
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        borderWidth: 1,
                        borderColor: tokens.border,
                        backgroundColor: tokens.popover,
                        alignItems: "center",
                        justifyContent: "center",
                        shadowColor: tokens.foreground,
                        shadowOpacity: 0.05,
                        shadowRadius: 6,
                        shadowOffset: { width: 0, height: 2 },
                        elevation: 1,
                      }}
                    >
                      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                        <Path
                          d="M19 12H5m6-6-6 6 6 6"
                          stroke={tokens.foreground}
                          strokeWidth={1.9}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </Svg>
                    </Pressable>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 999,
                        backgroundColor: tokens.muted,
                        borderWidth: 1,
                        borderColor: tokens.border,
                      }}
                    >
                      <View
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: codeStep ? tokens.success : tokens.unread,
                        }}
                      />
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight: "600",
                          color: codeStep ? tokens.success : tokens.link,
                        }}
                      >
                        {codeStep ? t`Step 2 of 2` : t`Step 1 of 2`}
                      </Text>
                    </View>
                  </View>

                  <View
                    style={{
                      flex: 1,
                      justifyContent: "center",
                      paddingVertical: compact ? 14 : 20,
                    }}
                  >
                    <View style={{ alignItems: "center", marginBottom: compact ? 16 : 22 }}>
                      {codeStep ? (
                        <View
                          style={{
                            width: compact ? 60 : 72,
                            height: compact ? 60 : 72,
                            borderRadius: compact ? 30 : 36,
                            backgroundColor: tokens.muted,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <View
                            style={{
                              width: compact ? 44 : 52,
                              height: compact ? 44 : 52,
                              borderRadius: compact ? 14 : 16,
                              borderWidth: 1,
                              borderColor: tokens.border,
                              backgroundColor: tokens.popover,
                              alignItems: "center",
                              justifyContent: "center",
                              shadowColor: tokens.foreground,
                              shadowOpacity: 0.08,
                              shadowRadius: 10,
                              shadowOffset: { width: 0, height: 4 },
                              elevation: 2,
                            }}
                          >
                            <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
                              <Path
                                d="M12 3 5 6v6c0 4.5 3 8.2 7 9 4-.8 7-4.5 7-9V6l-7-3Zm-2.5 9 1.7 1.7 3.6-3.6"
                                stroke={tokens.success}
                                strokeWidth={1.9}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </Svg>
                          </View>
                        </View>
                      ) : (
                        <View
                          style={{
                            width: 56,
                            height: 56,
                            borderRadius: 16,
                            borderWidth: 1,
                            borderColor: tokens.border,
                            backgroundColor: tokens.popover,
                            alignItems: "center",
                            justifyContent: "center",
                            shadowColor: tokens.foreground,
                            shadowOpacity: 0.08,
                            shadowRadius: 12,
                            shadowOffset: { width: 0, height: 4 },
                            elevation: 3,
                          }}
                        >
                          <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
                            <Path
                              d="M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm0 2 8 5 8-5"
                              stroke={tokens.unread}
                              strokeWidth={1.9}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </Svg>
                          <View
                            style={{
                              position: "absolute",
                              top: -2,
                              right: -2,
                              width: 10,
                              height: 10,
                              borderRadius: 5,
                              backgroundColor: tokens.workingDot,
                              borderWidth: 2,
                              borderColor: tokens.background,
                            }}
                          />
                        </View>
                      )}
                      <Text
                        accessibilityRole="header"
                        style={{
                          marginTop: compact ? 12 : 18,
                          fontSize: compact ? 24 : 28,
                          fontWeight: "700",
                          letterSpacing: -0.4,
                          textAlign: "center",
                          color: tokens.foreground,
                        }}
                      >
                        {codeStep ? t`Enter 6-Digit Code` : t`Sign in with Email`}
                      </Text>
                      {codeStep ? (
                        <View
                          style={{
                            marginTop: 8,
                            flexDirection: "row",
                            flexWrap: "wrap",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 5,
                          }}
                        >
                          <Text style={{ fontSize: 14.5, color: tokens.mutedForeground }}>
                            {t`Sent to`}
                          </Text>
                          <Text
                            style={{ fontSize: 14.5, fontWeight: "600", color: tokens.foreground }}
                          >
                            {email.trim() || t`your email`}
                          </Text>
                          <Pressable
                            accessibilityRole="button"
                            disabled={pending}
                            hitSlop={8}
                            onPress={() => {
                              setError(null);
                              setCode("");
                              dispatch({ type: "back" });
                            }}
                          >
                            <Text style={{ fontSize: 14.5, fontWeight: "600", color: tokens.link }}>
                              {t`Change`}
                            </Text>
                          </Pressable>
                        </View>
                      ) : (
                        <Text
                          style={{
                            marginTop: 8,
                            fontSize: 14.5,
                            lineHeight: 20,
                            textAlign: "center",
                            color: tokens.mutedForeground,
                            paddingHorizontal: 12,
                          }}
                        >
                          {t`We will send a 6-digit verification code to your inbox.`}
                        </Text>
                      )}
                    </View>

                    {codeStep ? (
                      <>
                        <View
                          style={{
                            position: "relative",
                            flexDirection: "row",
                            justifyContent: "space-between",
                            gap: narrow ? 6 : 8,
                            height: compact ? 48 : 54,
                          }}
                        >
                          {[0, 1, 2, 3, 4, 5].map((slot) => {
                            const char = code[slot] ?? "";
                            const active = slot === Math.min(code.length, CODE_LENGTH - 1);
                            return (
                              <View
                                key={slot}
                                style={{
                                  flex: 1,
                                  height: compact ? 48 : 54,
                                  borderRadius: 14,
                                  borderWidth: active ? 2 : 1,
                                  borderColor: active ? tokens.unread : tokens.border,
                                  backgroundColor: tokens.popover,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: char ? 20 : 18,
                                    fontWeight: "700",
                                    color: char ? tokens.foreground : tokens.mutedForeground,
                                  }}
                                >
                                  {char || "•"}
                                </Text>
                              </View>
                            );
                          })}
                          <TextInput
                            accessibilityLabel={t`Code`}
                            autoComplete="one-time-code"
                            autoFocus
                            caretHidden
                            keyboardType="number-pad"
                            maxLength={CODE_LENGTH}
                            placeholder={t`Code`}
                            placeholderTextColor="transparent"
                            textContentType="oneTimeCode"
                            value={code}
                            onChangeText={(value) => {
                              const digits = value.replace(/\D/g, "").slice(0, CODE_LENGTH);
                              setCode(digits);
                              if (digits.length === CODE_LENGTH) void submit(digits);
                            }}
                            onSubmitEditing={() => void submit()}
                            style={{
                              position: "absolute",
                              top: 0,
                              right: 0,
                              bottom: 0,
                              left: 0,
                              opacity: 0.01,
                              color: "transparent",
                            }}
                          />
                        </View>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            marginTop: 14,
                          }}
                        >
                          <Text style={{ fontSize: 13.5, color: tokens.mutedForeground }}>
                            {t`Didn’t get the code?`}
                          </Text>
                          {resendSeconds > 0 ? (
                            <Text
                              style={{
                                fontSize: 13.5,
                                fontWeight: "600",
                                color: tokens.foreground,
                                fontVariant: ["tabular-nums"],
                              }}
                            >
                              {t`Resend in ${formatEmailCodeCountdown(resendSeconds)}`}
                            </Text>
                          ) : (
                            <Pressable
                              accessibilityRole="button"
                              disabled={pending}
                              hitSlop={8}
                              onPress={() => void resendCode()}
                            >
                              <Text
                                style={{ fontSize: 13.5, fontWeight: "600", color: tokens.link }}
                              >
                                {t`Resend code`}
                              </Text>
                            </Pressable>
                          )}
                        </View>
                      </>
                    ) : (
                      <>
                        <Text
                          style={{
                            fontSize: 13.5,
                            fontWeight: "600",
                            color: tokens.foreground,
                            marginBottom: 8,
                          }}
                        >
                          {t`Email`}
                        </Text>
                        <View
                          style={{
                            height: 52,
                            borderRadius: 999,
                            borderWidth: 1,
                            borderColor: tokens.border,
                            backgroundColor: tokens.popover,
                            flexDirection: "row",
                            alignItems: "center",
                            paddingHorizontal: 16,
                            gap: 10,
                          }}
                        >
                          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                            <Path
                              d="M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm0 2 8 5 8-5"
                              stroke={tokens.mutedForeground}
                              strokeWidth={1.7}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </Svg>
                          <TextInput
                            accessibilityLabel={t`Email`}
                            autoCapitalize="none"
                            autoComplete="email"
                            keyboardType="email-address"
                            placeholder={t`you@company.com`}
                            placeholderTextColor={tokens.mutedForeground}
                            value={email}
                            onChangeText={(value) => {
                              setEmail(value);
                              setEmailBlurred(false);
                            }}
                            onBlur={() => setEmailBlurred(true)}
                            onSubmitEditing={() => void submit()}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              fontSize: 15,
                              color: tokens.foreground,
                            }}
                          />
                        </View>
                        {emailSuggestion && emailBlurred ? (
                          <Pressable
                            accessibilityRole="button"
                            hitSlop={8}
                            onPress={() => setEmail(emailSuggestion)}
                            style={{ marginTop: 8, paddingHorizontal: 4 }}
                          >
                            <Text style={{ color: tokens.warning, fontSize: 14 }}>
                              {t`Did you mean ${ph({ email: emailSuggestion })}?`}
                            </Text>
                          </Pressable>
                        ) : null}
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                            marginTop: 12,
                            paddingHorizontal: 4,
                          }}
                        >
                          <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
                            <Path
                              d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"
                              stroke={tokens.success}
                              strokeWidth={2}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </Svg>
                          <Text style={{ fontSize: 12.5, color: tokens.mutedForeground }}>
                            {t`Instant OTP · No password needed`}
                          </Text>
                        </View>
                      </>
                    )}

                    {error ? (
                      <Text
                        accessibilityRole="alert"
                        style={{ color: tokens.destructive, marginTop: 12, textAlign: "center" }}
                      >
                        {error}
                      </Text>
                    ) : null}

                    <Pressable
                      accessibilityRole="button"
                      disabled={pending || (codeStep && code.length < CODE_LENGTH)}
                      onPress={() => void submit()}
                      style={{
                        marginTop: 20,
                        height: 52,
                        borderRadius: 999,
                        backgroundColor: tokens.unread,
                        opacity: pending || (codeStep && code.length < CODE_LENGTH) ? 0.55 : 1,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        paddingHorizontal: 20,
                      }}
                    >
                      <Text
                        style={{
                          color: tokens.chatUserForeground,
                          fontSize: 16,
                          fontWeight: "600",
                        }}
                      >
                        {pending
                          ? t`Working…`
                          : codeStep
                            ? t`Verify & Continue`
                            : t`Send Verification Code`}
                      </Text>
                      {!pending && codeStep ? (
                        <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
                          <Path
                            d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm-3-10 2 2 4-4"
                            stroke={tokens.chatUserForeground}
                            strokeWidth={2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </Svg>
                      ) : !pending && !codeStep ? (
                        <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
                          <Path
                            d="M5 12h14m-6-6 6 6-6 6"
                            stroke={tokens.chatUserForeground}
                            strokeWidth={2.1}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </Svg>
                      ) : null}
                    </Pressable>
                  </View>

                  <View style={{ alignItems: "center", gap: 6, paddingTop: 12 }}>
                    {codeStep ? (
                      <Text
                        style={{
                          color: tokens.mutedForeground,
                          fontSize: 12.5,
                          textAlign: "center",
                        }}
                      >
                        {t`Check spam or promotions if not in inbox`}
                      </Text>
                    ) : googleProvider ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={pending}
                        hitSlop={8}
                        onPress={() => void startProvider(googleProvider)}
                      >
                        <Text style={{ color: tokens.link, fontSize: 14, fontWeight: "600" }}>
                          {t`Use Google instead`}
                        </Text>
                      </Pressable>
                    ) : providers.length > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={pending}
                        hitSlop={8}
                        onPress={() => {
                          setError(null);
                          dispatch({ type: "back" });
                        }}
                      >
                        <Text style={{ color: tokens.link, fontSize: 14, fontWeight: "600" }}>
                          {t`Use another sign-in method`}
                        </Text>
                      </Pressable>
                    ) : null}
                    <LegalLinks />
                  </View>
                </View>
              ) : (
                <View
                  style={
                    presented && !chooser
                      ? {
                          marginTop: 8,
                          borderWidth: 1,
                          borderColor: tokens.border,
                          backgroundColor: tokens.card,
                          borderRadius: 20,
                          paddingHorizontal: 20,
                          paddingVertical: 24,
                        }
                      : showWelcomeHero
                        ? { flex: 1 }
                        : undefined
                  }
                >
                  {presented && emailStep ? (
                    <Pressable
                      accessibilityRole="button"
                      hitSlop={8}
                      onPress={() => {
                        setError(null);
                        dispatch({ type: "back" });
                      }}
                      style={{
                        alignSelf: "flex-start",
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 2,
                        minHeight: 32,
                        marginBottom: 8,
                      }}
                    >
                      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
                        <Path
                          d="M15 6 9 12l6 6"
                          stroke={tokens.mutedForeground}
                          strokeWidth={1.8}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </Svg>
                      <Text
                        style={{ color: tokens.mutedForeground, fontSize: 15, fontWeight: "500" }}
                      >
                        {t`Back`}
                      </Text>
                    </Pressable>
                  ) : null}
                  {showWelcomeHero ? (
                    <View
                      style={{
                        flex: 1,
                        alignItems: "center",
                        justifyContent: "center",
                        paddingVertical: compact ? 4 : 8,
                      }}
                    >
                      <WelcomeHubHero />
                    </View>
                  ) : (
                    <>
                      <View style={{ alignItems: "center", marginBottom: 16 }}>
                        <AppMark size={72} />
                      </View>
                      <Text
                        accessibilityRole="header"
                        style={{
                          color: tokens.foreground,
                          fontSize: 32,
                          fontWeight: "500",
                          textAlign: "center",
                        }}
                      >
                        {resetSent || codeStep
                          ? t`Check your email`
                          : presented && mode === "in"
                            ? t`Welcome back`
                            : presented && mode === "up"
                              ? t`Create your account`
                              : mode === "in"
                                ? t`Sign in to Jeenora Desk`
                                : mode === "up"
                                  ? t`Sign up for Jeenora Desk`
                                  : t`Reset your password`}
                      </Text>
                    </>
                  )}
                  {resetSent ? (
                    <View style={{ alignItems: "center", marginTop: 28 }}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          dispatch({ type: "backToSignIn" });
                        }}
                      >
                        <Text style={{ color: tokens.foreground, fontSize: 15, fontWeight: "600" }}>
                          {t`Back to sign in`}
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <>
                      {capabilityError ? (
                        <View
                          accessibilityRole="alert"
                          style={{ marginTop: 12, alignItems: "center", gap: 10 }}
                        >
                          <Text style={{ color: tokens.destructive, textAlign: "center" }}>
                            {t`Could not load sign-in options`}
                          </Text>
                          <NativeActionButton
                            label={t`Retry`}
                            onPress={() => dispatch({ type: "retry" })}
                          />
                        </View>
                      ) : !reset && !showWelcomeHero ? (
                        <ActivityIndicator
                          color={tokens.mutedForeground}
                          accessibilityLabel={t`Loading…`}
                          style={{ marginTop: 16 }}
                        />
                      ) : null}
                      {reset && !reset.passwordAuth && mode !== "forgot" ? (
                        <SocialSignInButtons
                          providers={providers}
                          disabled={pending}
                          onPress={(providerId) => {
                            const provider = providers.find((item) => item.id === providerId);
                            if (provider) void startProvider(provider);
                          }}
                        />
                      ) : null}
                      {error && !reset?.passwordAuth ? (
                        <Text
                          accessibilityRole="alert"
                          style={{ color: tokens.destructive, marginTop: 12 }}
                        >
                          {error}
                        </Text>
                      ) : null}
                      {reset?.passwordAuth && codeStep ? (
                        <>
                          <TextInput
                            accessibilityLabel={t`Code`}
                            autoComplete="one-time-code"
                            autoFocus
                            keyboardType="number-pad"
                            maxLength={CODE_LENGTH}
                            placeholder={t`Code`}
                            placeholderTextColor={tokens.mutedForeground}
                            textContentType="oneTimeCode"
                            value={code}
                            onChangeText={(value) => {
                              const digits = value.replace(/\D/g, "").slice(0, CODE_LENGTH);
                              setCode(digits);
                              // iOS offers the code from Mail; a complete code signs in at once.
                              if (digits.length === CODE_LENGTH) void submit(digits);
                            }}
                            onSubmitEditing={() => void submit()}
                            style={{
                              marginTop: 28,
                              backgroundColor: fieldBackground,
                              borderRadius: 13,
                              padding: 16,
                              color: tokens.foreground,
                            }}
                          />
                          {error ? (
                            <Text style={{ color: tokens.destructive, marginTop: 12 }}>
                              {error}
                            </Text>
                          ) : null}
                          <NativeActionButton
                            disabled={pending || code.length < CODE_LENGTH}
                            label={pending ? t`Working…` : t`Continue`}
                            onPress={() => void submit()}
                            style={{ marginTop: 16 }}
                          />
                          <NativeActionButton
                            label={t`Back`}
                            prominence="quiet"
                            disabled={pending}
                            onPress={() => {
                              dispatch({ type: "back" });
                              setCode("");
                              setError(null);
                            }}
                            style={{ alignSelf: "center", marginTop: 16 }}
                          />
                        </>
                      ) : chooser ? null : reset?.passwordAuth &&
                        mode === "forgot" &&
                        (!reset.passwordReset || !reset.resetUrl) ? (
                        <>
                          <Text
                            style={{
                              color: tokens.mutedForeground,
                              fontSize: 15,
                              lineHeight: 22,
                              marginTop: 20,
                              textAlign: "center",
                            }}
                          >
                            {t`Password reset emails aren’t enabled on this server because outgoing email isn’t configured.`}
                          </Text>
                          <Text
                            style={{
                              color: tokens.mutedForeground,
                              fontSize: 15,
                              lineHeight: 22,
                              marginTop: 12,
                              textAlign: "center",
                            }}
                          >
                            {t`Ask your server administrator for help, or configure an email provider on the server to enable password resets.`}
                          </Text>
                          <View
                            style={{
                              flexDirection: "row",
                              justifyContent: "center",
                              alignItems: "center",
                              marginTop: 24,
                            }}
                          >
                            <Pressable
                              accessibilityRole="button"
                              hitSlop={8}
                              onPress={() => {
                                dispatch({ type: "switchMode", mode: "in" });
                                setError(null);
                              }}
                            >
                              <Text
                                style={{
                                  color: tokens.foreground,
                                  fontSize: 15,
                                  fontWeight: "600",
                                }}
                              >
                                {t`Back to sign in`}
                              </Text>
                            </Pressable>
                          </View>
                        </>
                      ) : reset?.passwordAuth ? (
                        <>
                          <TextInput
                            autoCapitalize="none"
                            autoComplete="email"
                            keyboardType="email-address"
                            placeholder={t`Email`}
                            placeholderTextColor={tokens.mutedForeground}
                            value={email}
                            onChangeText={(value) => {
                              setEmail(value);
                              setEmailBlurred(false);
                            }}
                            onBlur={() => setEmailBlurred(true)}
                            style={{
                              marginTop: presented ? 20 : 28,
                              backgroundColor: fieldBackground,
                              borderRadius: 13,
                              padding: 16,
                              color: tokens.foreground,
                            }}
                          />
                          {emailSuggestion && emailBlurred ? (
                            <Pressable
                              accessibilityRole="button"
                              hitSlop={8}
                              onPress={() => setEmail(emailSuggestion)}
                              style={{ marginTop: 8, paddingHorizontal: 4 }}
                            >
                              <Text style={{ color: tokens.warning, fontSize: 14 }}>
                                {t`Did you mean ${ph({ email: emailSuggestion })}?`}
                              </Text>
                            </Pressable>
                          ) : null}
                          {mode !== "forgot" && !codeFlow ? (
                            <View
                              style={{
                                marginTop: 12,
                                flexDirection: "row",
                                alignItems: "center",
                                backgroundColor: fieldBackground,
                                borderRadius: 13,
                              }}
                            >
                              <TextInput
                                autoComplete={mode === "in" ? "current-password" : "new-password"}
                                textContentType={mode === "in" ? "password" : "newPassword"}
                                passwordRules={mode === "in" ? undefined : PASSWORD_RULES}
                                maxLength={MAX_PASSWORD_LENGTH}
                                placeholder={t`Password`}
                                placeholderTextColor={tokens.mutedForeground}
                                returnKeyType="go"
                                autoCapitalize="none"
                                autoCorrect={false}
                                secureTextEntry={!passwordVisible}
                                value={password}
                                onChangeText={setPassword}
                                onSubmitEditing={() => void submit()}
                                style={{
                                  flex: 1,
                                  minWidth: 0,
                                  padding: 16,
                                  color: tokens.foreground,
                                }}
                              />
                              <NativeActionButton
                                accessibilityLabel={
                                  passwordVisible ? t`Hide password` : t`Show password`
                                }
                                icon={{
                                  ios: passwordVisible ? "eye.slash" : "eye",
                                  android: passwordVisible ? "eye-off-outline" : "eye-outline",
                                }}
                                prominence="quiet"
                                onPress={() => setPasswordVisible((visible) => !visible)}
                                style={{
                                  alignSelf: "center",
                                  minWidth: 44,
                                  minHeight: 44,
                                  marginRight: 4,
                                }}
                              />
                            </View>
                          ) : null}
                          {error ? (
                            <Text style={{ color: tokens.destructive, marginTop: 12 }}>
                              {error}
                            </Text>
                          ) : null}
                          <NativeActionButton
                            disabled={pending}
                            label={
                              pending
                                ? t`Working…`
                                : usingCode
                                  ? t`Continue`
                                  : mode === "in"
                                    ? t`Sign in`
                                    : mode === "up"
                                      ? t`Sign up`
                                      : t`Send reset link`
                            }
                            onPress={() => void submit()}
                            style={{ marginTop: 16 }}
                          />
                          {mode === "in" && !codeFlow ? (
                            <Pressable
                              accessibilityRole="button"
                              hitSlop={8}
                              onPress={() => {
                                dispatch({ type: "switchMode", mode: "forgot" });
                                setError(null);
                              }}
                              style={{ alignSelf: "center", marginTop: 16 }}
                            >
                              <Text
                                style={{
                                  color: tokens.foreground,
                                  fontSize: 14,
                                  fontWeight: "600",
                                }}
                              >
                                {t`Forgot password?`}
                              </Text>
                            </Pressable>
                          ) : null}
                          <View
                            style={{
                              flexDirection: "row",
                              justifyContent: "center",
                              alignItems: "center",
                              marginTop: 24,
                            }}
                          >
                            <Text style={{ color: tokens.mutedForeground, fontSize: 15 }}>
                              {mode === "in"
                                ? t`Don’t have an account?`
                                : mode === "up"
                                  ? t`Already have an account?`
                                  : ""}
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              hitSlop={8}
                              onPress={() => {
                                dispatch({ type: "switchMode", mode: mode === "in" ? "up" : "in" });
                                setError(null);
                              }}
                              style={{ marginLeft: 5 }}
                            >
                              <Text
                                style={{
                                  color: tokens.foreground,
                                  fontSize: 15,
                                  fontWeight: "600",
                                }}
                              >
                                {mode === "in"
                                  ? t`Sign up`
                                  : mode === "up"
                                    ? t`Sign in`
                                    : t`Back to sign in`}
                              </Text>
                            </Pressable>
                          </View>
                        </>
                      ) : null}
                    </>
                  )}
                </View>
              )}
            </ScrollView>
            {chooser || (capabilitiesLoading && showWelcomeHero) ? (
              <View
                style={{
                  width: "100%",
                  maxWidth: wideLayout ? FORM_COLUMN_WIDTH : undefined,
                  alignSelf: "center",
                  paddingHorizontal: wideLayout ? 24 : 20,
                  paddingTop: 4,
                  paddingBottom: 8,
                  minHeight: 116,
                  justifyContent: "center",
                }}
              >
                {chooser ? (
                  <>
                    <SocialSignInButtons
                      providers={providers}
                      disabled={pending}
                      compact
                      onEmail={() => {
                        setError(null);
                        dispatch({ type: "chooseEmail" });
                      }}
                      onPress={(providerId) => {
                        const provider = providers.find((item) => item.id === providerId);
                        if (provider) void startProvider(provider);
                      }}
                    />
                    {error ? (
                      <Text
                        accessibilityRole="alert"
                        style={{ color: tokens.destructive, marginTop: 12, textAlign: "center" }}
                      >
                        {error}
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <ActivityIndicator
                    color={tokens.mutedForeground}
                    accessibilityLabel={t`Loading…`}
                  />
                )}
              </View>
            ) : null}
            {returnTo ? (
              <Pressable
                accessibilityRole="button"
                disabled={pending}
                hitSlop={12}
                onPress={() => void returnToAccount()}
                style={{ alignItems: "center", paddingHorizontal: 24, paddingTop: 8 }}
              >
                <Text style={{ color: tokens.mutedForeground, fontSize: 13 }}>
                  {t`Back to ${ph({ email: returnTo.email })}`}
                </Text>
              </Pressable>
            ) : null}
            {showWelcomeHero || (otpScreen && !codeStep) ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                  paddingHorizontal: 24,
                  paddingTop: 4,
                  paddingBottom: 4,
                }}
              >
                <Svg width={13} height={13} viewBox="0 0 24 24" fill="none">
                  <Path
                    d="M12 3 5 6v6c0 4.5 3 8.2 7 9 4-.8 7-4.5 7-9V6l-7-3Zm-2.5 9 1.7 1.7 3.6-3.6"
                    stroke={tokens.success}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
                <Text
                  style={{
                    color: tokens.mutedForeground,
                    fontSize: 12,
                  }}
                >
                  {t`Secured by Jeenora Desk`}
                </Text>
              </View>
            ) : null}
          </View>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
