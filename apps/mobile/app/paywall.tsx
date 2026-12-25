import { MenuView } from "@expo/ui/community/menu";
import { useLingui } from "@lingui/react/macro";
import { paymentOverdue } from "@rakazo/contracts";
import { canDeleteOrganization } from "@rakazo/core";
import { writeSaved } from "@rakazo/core/query";
import { botColors, typeScale } from "@rakazo/ui-tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, BackHandler, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BotAvatar } from "../components/bots/bot-avatar";
import { useOrganizationMenuAction } from "../components/inbox/organization-menu";
import { LegalLinks } from "../components/legal/legal-links";
import { GlassIconButton } from "../components/native/glass-icon-button";
import { NativeActionButton } from "../components/native/native-action-button";
import { NativeSymbol } from "../components/native/native-symbol";
import { useAccountDeletion } from "../components/settings/account-deletion";
import { LoadFailure } from "../components/ui/load-failure";
import { LoadingIndicator } from "../components/ui/loading-indicator";
import { errorText } from "../lib/api/user-error";
import { signOut } from "../lib/auth/api-auth";
import { replaceWithSignIn } from "../lib/auth/auth-routing";
import { planEndsAt, setPaywallShown } from "../lib/billing/billing";
import { endCallBeforeSessionEnd } from "../lib/calls/call-session";
import { useDateLocale } from "../lib/i18n/i18n";
import { FORM_COLUMN_WIDTH } from "../lib/layout/adaptive-layout";
import { useContentBottomInset } from "../lib/layout/content-bottom-inset";
import { useSideInsets } from "../lib/layout/side-insets";
import { useMobileTokens } from "../lib/native/native";
import { formRead, queryClient, rpcQuery, useSave } from "../lib/query/query";
import { useScreenQuery } from "../lib/query/screen-query";
import {
  activeOrganization,
  organizationSwitchActions,
  useOrganizations,
} from "../lib/spaces/organizations";
import { confirmUnsentSendLoss } from "../lib/thread/send/unsent-send-warning";

// Bots carry the app's only colour, so the paywall's colour is a small crew of them.
const CREW = [
  { color: botColors[4], shape: 1, size: 40 },
  { color: botColors[0], shape: 3, size: 52 },
  { color: botColors[1], shape: 0, size: 64 },
  { color: botColors[3], shape: 2, size: 52 },
  { color: botColors[6], shape: 4, size: 40 },
];

/**
 * Shown over the app until the organization can run bots. The app sells nothing and links to no
 * payment: a plan is arranged on the website, and Refresh picks it up here.
 */
export default function Paywall() {
  const sideInsets = useSideInsets();
  const { t } = useLingui();
  const dateLocale = useDateLocale();
  const tokens = useMobileTokens();
  const insets = useSafeAreaInsets();
  const contentBottomInset = useContentBottomInset();
  const router = useRouter();
  const dismissible = useLocalSearchParams<{ dismissible?: string }>().dismissible === "1";
  const leaving = useRef(false);
  const deletion = useAccountDeletion();
  const organizations = useOrganizations(!dismissible).data;
  const organizationAction = useOrganizationMenuAction(organizations);
  const active = activeOrganization(organizations);
  const deletableOrganization =
    active && canDeleteOrganization(organizations?.organizations ?? [], active) ? active : null;

  useEffect(() => {
    if (deletion.error) Alert.alert(deletion.error);
  }, [deletion.error]);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    setPaywallShown(true);
    return () => setPaywallShown(false);
  }, []);

  useEffect(() => {
    if (dismissible) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, [dismissible]);

  // A plan arranged on the web shows up when the app reads again, as it does on coming back.
  const statusRead = formRead(rpcQuery("billing/status"));
  const statusQuery = useScreenQuery(statusRead);
  const status = (statusQuery.isFetchedAfterMount && statusQuery.data) || null;
  const loadFailed = Boolean(statusQuery.error) && !statusQuery.isFetching;
  const { refetch } = statusQuery;
  const load = () => void refetch();
  useEffect(() => {
    if (!status) return;
    // Only the required paywall gives way once access lands.
    if (status.access && !dismissible) setStarted(true);
  }, [status, dismissible]);

  const refresh = useSave({
    save: async (_, send) => {
      const next = await send("billing/refresh", undefined);
      await writeSaved(queryClient, statusRead.queryKey, () => next);
      return next;
    },
    onSaved: (next) => {
      if (dismissible && next.access) router.back();
    },
    onFailed: (err) => Alert.alert(errorText(err, t`Could not check billing`)),
  });

  async function leave() {
    // Held from the tap, so a second tap while the unsent-message check runs starts nothing.
    if (leaving.current) return;
    leaving.current = true;
    try {
      if (!(await confirmUnsentSendLoss("sign-out"))) return;
      // Hang up while the session still exists, so the server records the call's end.
      await endCallBeforeSessionEnd();
      await signOut();
      replaceWithSignIn();
    } catch (err) {
      Alert.alert(errorText(err, t`Could not sign out`));
    } finally {
      leaving.current = false;
    }
  }

  const topBar = (
    // A solid row, so scrolled content never slides under the status bar or this action.
    <View
      style={[
        styles.topBar,
        { paddingTop: insets.top, height: insets.top + 52, backgroundColor: tokens.background },
      ]}
    >
      {dismissible ? (
        <GlassIconButton
          accessibilityLabel={t`Close`}
          ios="xmark"
          android="close"
          onPress={() => router.back()}
        />
      ) : (
        <MenuView
          actions={[
            ...organizationSwitchActions(organizations),
            ...(deletableOrganization
              ? [
                  {
                    id: "delete-organization",
                    title: t`Delete organization`,
                    attributes: { destructive: true },
                  },
                ]
              : []),
            { id: "sign-out", title: t`Sign out` },
            { id: "delete", title: t`Delete account` },
          ]}
          onPressAction={({ nativeEvent }) => {
            if (refresh.pending || deletion.pending) return;
            if (nativeEvent.event === "delete") void deletion.request();
            else if (nativeEvent.event === "delete-organization")
              router.push("/organization?delete=1");
            else if (nativeEvent.event === "sign-out") void leave();
            else organizationAction(nativeEvent.event);
          }}
          // The 44-point target reaches 2 points past the bar's inset so the icon stays put; the
          // menu host drops its child's margin, so the offset sits on the host.
          style={{ marginEnd: -2 }}
        >
          <View
            accessible
            accessibilityLabel={t`Account`}
            accessibilityRole="button"
            style={styles.account}
          >
            <NativeSymbol
              ios="person.crop.circle"
              android="person-circle-outline"
              size={24}
              color={tokens.mutedForeground}
            />
          </View>
        </MenuView>
      )}
      {deletion.dialog}
    </View>
  );

  if (!status) {
    return (
      <View style={[styles.screen, { backgroundColor: tokens.background }, sideInsets]}>
        {topBar}
        <View style={[styles.screen, styles.center]}>
          {loadFailed ? (
            <LoadFailure
              message={t`Could not load billing`}
              actionLabel={t`Try again`}
              centered
              onRetry={load}
            />
          ) : (
            <LoadingIndicator accessibilityLabel={t`Loading…`} />
          )}
        </View>
      </View>
    );
  }

  if (started) {
    const endsAt = planEndsAt(status);
    const freeUntil = endsAt
      ? new Date(endsAt).toLocaleDateString(dateLocale, { month: "long", day: "numeric" })
      : null;
    return (
      <View
        style={[
          styles.screen,
          styles.center,
          { backgroundColor: tokens.background, paddingBottom: contentBottomInset + 16 },
          sideInsets,
        ]}
      >
        <View style={styles.done}>
          <NativeSymbol
            ios="checkmark.circle.fill"
            android="checkmark-circle"
            size={64}
            color={tokens.success}
          />
          <Text accessibilityRole="header" style={[styles.title, { color: tokens.foreground }]}>
            {status.state === "trialing" ? t`Your free trial has started` : t`You're all set`}
          </Text>
          {status.state === "trialing" && freeUntil ? (
            <Text style={[styles.lead, { color: tokens.mutedForeground }]}>
              {t`Free until ${freeUntil}`}
            </Text>
          ) : null}
        </View>
        <View style={styles.footer}>
          <NativeActionButton label={t`Start using Jeenora Desk`} onPress={() => router.back()} />
        </View>
      </View>
    );
  }

  const overdue = paymentOverdue(status) && !dismissible;
  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: tokens.background, paddingBottom: contentBottomInset + 16 },
        sideInsets,
      ]}
    >
      {topBar}
      <View style={styles.done}>
        <View
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.crew}
        >
          {CREW.map((bot, index) => (
            <View key={bot.color} style={[styles.crewBot, { zIndex: index === 2 ? 2 : index % 2 }]}>
              <BotAvatar
                color={`${bot.color}::shape_${bot.shape}`}
                size={bot.size}
                motion={index === 2 ? "live" : "static"}
              />
            </View>
          ))}
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: tokens.foreground }]}>
          {overdue ? t`Payment failed` : t`No plan yet`}
        </Text>
        <Text style={[styles.lead, { color: tokens.mutedForeground }]}>
          {overdue
            ? t`Your last payment didn't go through. Once it's resolved, tap Refresh.`
            : t`Sign in with an account that has an active plan, then tap Refresh.`}
        </Text>
      </View>
      <View style={styles.footer}>
        <NativeActionButton
          label={t`Refresh`}
          busy={refresh.pending}
          onPress={() => refresh.run()}
        />
        <LegalLinks pages={["terms", "privacy", "refunds"]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  topBar: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  account: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "600", textAlign: "center" },
  lead: { ...typeScale.body, textAlign: "center" },
  crew: { flexDirection: "row", alignItems: "flex-end", justifyContent: "center", height: 68 },
  crewBot: { marginHorizontal: -5 },
  footer: {
    gap: 10,
    width: "100%",
    maxWidth: FORM_COLUMN_WIDTH,
    alignSelf: "center",
    paddingHorizontal: 24,
  },
  done: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, paddingHorizontal: 32 },
});
