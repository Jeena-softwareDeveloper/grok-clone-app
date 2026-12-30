import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { FORM_COLUMN_WIDTH } from "../../lib/layout/adaptive-layout";
import { SocialSignInButtons } from "../settings/social-sign-in-buttons";

export function SignInFooter({
  chooser,
  capabilitiesLoading,
  showWelcomeHero,
  landing,
  wideLayout,
  providers,
  pending,
  error,
  returnTo,
  tokens,
  onEmail,
  onProvider,
  onReturn,
}: {
  chooser: boolean;
  capabilitiesLoading: boolean;
  showWelcomeHero: boolean;
  landing: boolean;
  wideLayout: boolean;
  providers: Parameters<typeof SocialSignInButtons>[0]["providers"];
  pending: boolean;
  error: string | null;
  returnTo: { email: string } | undefined;
  tokens: { mutedForeground: string; destructive: string; success: string };
  onEmail: () => void;
  onProvider: (providerId: string) => void;
  onReturn: () => void;
}) {
  const { t } = useLingui();
  return (
    <>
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
                onEmail={onEmail}
                onPress={onProvider}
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
            <ActivityIndicator color={tokens.mutedForeground} accessibilityLabel={t`Loading…`} />
          )}
        </View>
      ) : null}
      {returnTo ? (
        <Pressable
          accessibilityRole="button"
          disabled={pending}
          hitSlop={12}
          onPress={onReturn}
          style={{ alignItems: "center", paddingHorizontal: 24, paddingTop: 8 }}
        >
          <Text style={{ color: tokens.mutedForeground, fontSize: 13 }}>
            {t`Back to ${ph({ email: returnTo.email })}`}
          </Text>
        </Pressable>
      ) : null}
      {showWelcomeHero || landing ? (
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
          <Text style={{ color: tokens.mutedForeground, fontSize: 12 }}>
            {t`Secured by Jeenora Desk`}
          </Text>
        </View>
      ) : null}
    </>
  );
}
