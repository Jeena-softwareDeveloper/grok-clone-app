import { useLingui } from "@lingui/react/macro";
import { formatEmailCodeCountdown } from "@rakazo/core";
import { Pressable, Text, TextInput, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useMobileTokens } from "../../lib/native/native";
import { LegalLinks } from "../legal/legal-links";

export function EmailCodeStep({
  compact,
  email,
  code,
  pending,
  error,
  resendSeconds,
  onBack,
  onCode,
  onResend,
  onVerify,
}: {
  compact: boolean;
  email: string;
  code: string;
  pending: boolean;
  error: string | null;
  resendSeconds: number;
  onBack: () => void;
  onCode: (value: string) => void;
  onResend: () => void;
  onVerify: () => void;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  return (
    <View style={{ flex: 1, justifyContent: "space-between" }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Back`}
          disabled={pending}
          hitSlop={8}
          onPress={onBack}
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: tokens.border,
            backgroundColor: tokens.popover,
            alignItems: "center",
            justifyContent: "center",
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
      <View style={{ flex: 1, justifyContent: "center", paddingVertical: compact ? 14 : 20 }}>
        <Text
          accessibilityRole="header"
          style={{
            fontSize: compact ? 24 : 28,
            fontWeight: "700",
            textAlign: "center",
            color: tokens.foreground,
          }}
        >
          {t`Enter 6-Digit Code`}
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
          <Text style={{ fontSize: 14.5, color: tokens.mutedForeground }}>{t`Sent to`}</Text>
          <Text style={{ fontSize: 14.5, fontWeight: "600", color: tokens.foreground }}>
            {email.trim() || t`your email`}
          </Text>
          <Pressable accessibilityRole="button" disabled={pending} hitSlop={8} onPress={onBack}>
            <Text style={{ fontSize: 14.5, fontWeight: "600", color: tokens.primary }}>
              {t`Change`}
            </Text>
          </Pressable>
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
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: tokens.foreground }}>
              {t`Resend in ${formatEmailCodeCountdown(resendSeconds)}`}
            </Text>
          ) : (
            <Pressable accessibilityRole="button" disabled={pending} hitSlop={8} onPress={onResend}>
              <Text style={{ fontSize: 13.5, fontWeight: "600", color: tokens.primary }}>
                {t`Resend code`}
              </Text>
            </Pressable>
          )}
        </View>
        <TextInput
          accessibilityLabel={t`Code`}
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          keyboardType="number-pad"
          maxLength={6}
          placeholder={t`Code`}
          placeholderTextColor={tokens.mutedForeground}
          value={code}
          onChangeText={onCode}
          style={{
            marginTop: 20,
            borderRadius: 13,
            padding: 16,
            color: tokens.foreground,
            backgroundColor: tokens.muted,
            textAlign: "center",
            fontSize: 24,
            letterSpacing: 8,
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
        <Pressable
          accessibilityRole="button"
          disabled={pending || code.length < 6}
          onPress={onVerify}
          style={{
            marginTop: 20,
            height: 52,
            borderRadius: 999,
            backgroundColor: tokens.primary,
            opacity: pending || code.length < 6 ? 0.55 : 1,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: tokens.primaryForeground, fontSize: 16, fontWeight: "600" }}>
            {pending ? t`Working…` : t`Verify & Continue`}
          </Text>
        </Pressable>
      </View>
      <View style={{ alignItems: "center", gap: 6, paddingTop: 12 }}>
        <Text style={{ color: tokens.mutedForeground, fontSize: 12.5, textAlign: "center" }}>
          {t`Check spam or promotions if not in inbox`}
        </Text>
        <LegalLinks />
      </View>
    </View>
  );
}
