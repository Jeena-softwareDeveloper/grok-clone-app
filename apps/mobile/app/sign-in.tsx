import { ph } from "@lingui/core/macro";
import { formatEmailCodeCountdown, MAX_PASSWORD_LENGTH, PASSWORD_RULES } from "@rakazo/core";
import { Redirect } from "expo-router";

import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  Text,
  TextInput,
  TouchableWithoutFeedback,
  View,
} from "react-native";
import { KeyboardAwareScrollView, KeyboardStickyView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { SignInFooter } from "../components/auth/sign-in-footer";
import { RiseIn } from "../components/auth/sign-in-rise";
import { WelcomeHubHero } from "../components/auth/welcome-hub-hero";
import { LegalLinks } from "../components/legal/legal-links";
import { NativeActionButton } from "../components/native/native-action-button";
import { SocialSignInButtons } from "../components/settings/social-sign-in-buttons";
import { AppMark } from "../components/ui/app-mark";
import { useFormLift } from "../lib/auth/use-form-lift";
import { useSignIn } from "../lib/auth/use-sign-in";
import { hasIncomingShare } from "../lib/composer/incoming-share";
import { FORM_COLUMN_WIDTH } from "../lib/layout/adaptive-layout";

export default function SignIn() {
  const {
    mode,
    t,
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
    emailStep,
    emailSuggestion,
    error,
    fieldBackground,
    hasSession,
    height,
    landing,
    openMailApp,
    otpScreen,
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
    setEmail,
    setEmailBlurred,
    setError,
    setPassword,
    setPasswordVisible,
    showWelcomeHero,
    startProvider,
    submit,
    tokens,
    usingCode,
    wideLayout,
  } = useSignIn();
  const { formLift, formLiftGap, keyboardVisible, measureFormLiftGap } = useFormLift({
    height,
    landing,
  });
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
  return (
    <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: tokens.background }}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <View style={{ flex: 1 }}>
          {landing ? (
            <View
              style={{
                flex: 1,
                width: "100%",
                maxWidth: wideLayout ? FORM_COLUMN_WIDTH : undefined,
                alignSelf: "center",
                paddingHorizontal: wideLayout ? 24 : 20,
                paddingVertical: 12,
              }}
            >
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
              <KeyboardStickyView
                enabled={!call}
                // The form already sits above the legal links, so lift only far enough to clear the keyboard.
                offset={{ opened: formLiftGap }}
                style={{ backgroundColor: tokens.background }}
              >
                <View
                  ref={formLift}
                  onLayout={() => {
                    if (!keyboardVisible.current) measureFormLiftGap();
                  }}
                >
                  <RiseIn>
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
                        onFocus={() => {
                          keyboardVisible.current = true;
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
                      disabled={pending}
                      onPress={() => void submit()}
                      style={{
                        marginTop: 14,
                        height: 52,
                        borderRadius: 999,
                        backgroundColor: tokens.primary,
                        opacity: pending ? 0.55 : 1,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        paddingHorizontal: 20,
                      }}
                    >
                      <Text
                        style={{
                          color: tokens.primaryForeground,
                          fontSize: 16,
                          fontWeight: "600",
                        }}
                      >
                        {pending ? t`Working…` : t`Send sign-in link`}
                      </Text>
                      {!pending ? (
                        <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
                          <Path
                            d="M5 12h14m-6-6 6 6-6 6"
                            stroke={tokens.primaryForeground}
                            strokeWidth={2.1}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </Svg>
                      ) : null}
                    </Pressable>
                  </RiseIn>
                </View>
              </KeyboardStickyView>
              <View
                style={{
                  alignItems: "center",
                  paddingTop: compact ? 20 : 32,
                  paddingBottom: compact ? 4 : 12,
                }}
              >
                <LegalLinks />
              </View>
            </View>
          ) : (
            <KeyboardAwareScrollView
              enabled={!call}
              // Keeps the field and the button under it above the keyboard.
              bottomOffset={96}
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: "center",
                width: "100%",
                maxWidth: wideLayout ? FORM_COLUMN_WIDTH : undefined,
                alignSelf: "center",
                paddingHorizontal: wideLayout ? 24 : 20,
                paddingVertical: otpScreen || showWelcomeHero ? 12 : 16,
              }}
              keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
              keyboardShouldPersistTaps="handled"
            >
              {otpScreen ? (
                <View style={{ flex: 1, justifyContent: "space-between" }}>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t`Back`}
                      disabled={pending}
                      hitSlop={8}
                      onPress={() => {
                        setError(null);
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
                  </View>

                  <View
                    style={{
                      flex: 1,
                      justifyContent: "center",
                      paddingVertical: compact ? 14 : 20,
                    }}
                  >
                    <View style={{ alignItems: "center", marginBottom: compact ? 16 : 22 }}>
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
                        {t`Check your email`}
                      </Text>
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
                            dispatch({ type: "back" });
                          }}
                        >
                          <Text
                            style={{ fontSize: 14.5, fontWeight: "600", color: tokens.primary }}
                          >
                            {t`Change`}
                          </Text>
                        </Pressable>
                      </View>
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
                        {t`Didn’t get the email?`}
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
                          onPress={() => void resendLink()}
                        >
                          <Text
                            style={{ fontSize: 13.5, fontWeight: "600", color: tokens.primary }}
                          >
                            {t`Resend link`}
                          </Text>
                        </Pressable>
                      )}
                    </View>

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
                      disabled={pending}
                      onPress={openMailApp}
                      style={{
                        marginTop: 20,
                        height: 52,
                        borderRadius: 999,
                        backgroundColor: tokens.primary,
                        opacity: pending ? 0.55 : 1,
                        alignItems: "center",
                        justifyContent: "center",
                        paddingHorizontal: 20,
                      }}
                    >
                      <Text
                        style={{
                          color: tokens.primaryForeground,
                          fontSize: 16,
                          fontWeight: "600",
                        }}
                      >
                        {pending ? t`Working…` : t`Open mail app`}
                      </Text>
                    </Pressable>
                  </View>

                  <View style={{ alignItems: "center", gap: 6, paddingTop: 12 }}>
                    <Text
                      style={{
                        color: tokens.mutedForeground,
                        fontSize: 12.5,
                        textAlign: "center",
                      }}
                    >
                      {t`Check spam or promotions if not in inbox`}
                    </Text>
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
                      {chooser ? null : reset?.passwordAuth &&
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
                          {/* Accounts are made on the website when this app cannot sell a plan. */}
                          {mode === "in" && reset?.registrationOpen === false ? null : (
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
                                  dispatch({
                                    type: "switchMode",
                                    mode: mode === "in" ? "up" : "in",
                                  });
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
                          )}
                        </>
                      ) : null}
                    </>
                  )}
                </View>
              )}
            </KeyboardAwareScrollView>
          )}
          <SignInFooter
            chooser={chooser}
            capabilitiesLoading={capabilitiesLoading}
            showWelcomeHero={showWelcomeHero}
            landing={landing}
            wideLayout={wideLayout}
            providers={providers}
            pending={pending}
            error={error}
            returnTo={returnTo}
            tokens={tokens}
            onEmail={() => {
              setError(null);
              dispatch({ type: "chooseEmail" });
            }}
            onProvider={(providerId) => {
              const provider = providers.find((item) => item.id === providerId);
              if (provider) void startProvider(provider);
            }}
            onReturn={() => void returnToAccount()}
          />
        </View>
      </TouchableWithoutFeedback>
    </SafeAreaView>
  );
}
