import { MenuView } from "@expo/ui/community/menu";
import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { BillingStatus } from "@rakazo/contracts";
import { paymentOverdue, SELF_HOST_URL } from "@rakazo/contracts";
import { canDeleteOrganization } from "@rakazo/core";
import { writeSaved } from "@rakazo/core/query";
import { formatBillingAmount } from "@rakazo/i18n/billing";
import { botColors, typeScale } from "@rakazo/ui-tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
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
import { currentApiBase } from "../lib/api/api";
import { errorText } from "../lib/api/user-error";
import { translucentColor } from "../lib/appearance/color";
import { signOut } from "../lib/auth/api-auth";
import { replaceWithSignIn } from "../lib/auth/auth-routing";
import type { Plan } from "../lib/billing/billing";
import {
  openBillingPage,
  planEndsAt,
  purchaseCompleted,
  setPaywallShown,
} from "../lib/billing/billing";
import { useInPageCheckout } from "../lib/billing/in-page-checkout";
import { usePurchasesAllowed, useWebPlanLinkAllowed } from "../lib/billing/store-billing";
import { endCallBeforeSessionEnd } from "../lib/calls/call-session";
import { useDateLocale } from "../lib/i18n/i18n";
import { FORM_COLUMN_WIDTH } from "../lib/layout/adaptive-layout";
import { useContentBottomInset } from "../lib/layout/content-bottom-inset";
import { useSideInsets } from "../lib/layout/side-insets";
import { useMobileTokens } from "../lib/native/native";
import { openExternalUrl } from "../lib/platform/open-url";
import { formRead, queryClient, rpcQuery, useSave } from "../lib/query/query";
import { useScreenQuery } from "../lib/query/screen-query";
import {
  activeOrganization,
  organizationSwitchActions,
  useOrganizations,
} from "../lib/spaces/organizations";
import { confirmUnsentSendLoss } from "../lib/thread/send/unsent-send-warning";

type SymbolName = ComponentProps<typeof NativeSymbol>["android"];

// Bots carry the app's only colour, so the paywall's colour is a small crew of them.
const CREW = [
  { color: botColors[4], shape: 1, size: 40 },
  { color: botColors[0], shape: 3, size: 52 },
  { color: botColors[1], shape: 0, size: 64 },
  { color: botColors[3], shape: 2, size: 52 },
  { color: botColors[6], shape: 4, size: 40 },
];

/**
 * The plan choice. Shown over the app until the organization can run bots, and from Billing
 * (`?dismissible=1`) to pick a plan without leaving what was open.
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
  const purchasesAllowed = usePurchasesAllowed();
  const webPlanLink = useWebPlanLinkAllowed();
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
  const [started, setStarted] = useState<Plan | null>(null);
  useEffect(() => {
    setPaywallShown(true);
    return () => setPaywallShown(false);
  }, []);

  useEffect(() => {
    if (dismissible) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, [dismissible]);

  // Older binaries finish checkout in Safari, so this reads again when the app comes back.
  const statusRead = formRead(rpcQuery("billing/status"));
  const statusQuery = useScreenQuery(statusRead);
  const status = (statusQuery.isFetchedAfterMount && statusQuery.data) || null;
  const plansQuery = useScreenQuery(rpcQuery("billing/plans"), { enabled: purchasesAllowed });
  const saasPlans = plansQuery.data ?? [];
  const [selectedSaasPlanId, setSelectedSaasPlanId] = useState<string | null>(null);
  const [chosenInterval, setChosenInterval] = useState<"month" | "year">("month");
  const activeSaasPlan =
    saasPlans.find((item) => item.id === selectedSaasPlanId) ?? saasPlans[0] ?? null;
  const activeInterval =
    activeSaasPlan?.kind === "subscription" && activeSaasPlan.annualPriceMinor !== null
      ? chosenInterval
      : "month";
  const loadFailed = Boolean(statusQuery.error) && !statusQuery.isFetching;
  const { refetch } = statusQuery;
  const load = () => void refetch();
  useEffect(() => {
    if (!status) return;
    // Only the required paywall gives way once access lands.
    if (status.access && !dismissible) setStarted((current) => current ?? "credits");
  }, [status, dismissible]);

  const inPageCheckout = useInPageCheckout();
  const checkout = useSave({
    save: async (_input: { before: BillingStatus }, send) => {
      if (!activeSaasPlan) return send("billing/refresh", undefined);
      const result = await send("billing/startPlanCheckout", {
        planId: activeSaasPlan.id,
        interval: activeInterval,
        client: "mobile",
      });
      const next = result.url
        ? await inPageCheckout.open({ url: result.url, checkout: result.checkout }, send)
        : await send("billing/refresh", undefined);
      await writeSaved(queryClient, statusRead.queryKey, () => next);
      return next;
    },
    onSaved: (next, input) => {
      if (purchaseCompleted(input.before, next)) setStarted("credits");
    },
    onFailed: (err) => Alert.alert(errorText(err, t`Could not open billing`)),
  });
  const pending = checkout.pending;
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
  const portal = useSave({
    save: async (_, send) => {
      const { url } = await send("billing/portal", { client: "mobile" });
      const next = await openBillingPage(url, send);
      await writeSaved(queryClient, statusRead.queryKey, () => next);
      return next;
    },
    onFailed: (err) => Alert.alert(errorText(err, t`Could not open billing`)),
  });

  function choose() {
    if (status && activeSaasPlan) checkout.run({ before: status });
  }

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
            if (pending || deletion.pending) return;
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
          {
            backgroundColor: tokens.background,
            paddingBottom: contentBottomInset + 16,
          },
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
              {t`Free until ${ph({ date: freeUntil })}`}
            </Text>
          ) : null}
        </View>
        <View style={styles.footer}>
          <NativeActionButton
            label={started === "byok" ? t`Connect your AI` : t`Start using Jeenora Desk`}
            onPress={() => {
              router.back();
              if (started === "byok") router.push("/models");
            }}
          />
        </View>
      </View>
    );
  }

  const notice = (title: string, detail: string | null, action: ReactNode) => (
    <View
      style={[
        styles.screen,
        { backgroundColor: tokens.background, paddingBottom: contentBottomInset + 16 },
        sideInsets,
      ]}
    >
      {topBar}
      <View style={styles.done}>
        <Text accessibilityRole="header" style={[styles.title, { color: tokens.foreground }]}>
          {title}
        </Text>
        {detail ? (
          <Text style={[styles.lead, { color: tokens.mutedForeground }]}>{detail}</Text>
        ) : null}
      </View>
      {action}
    </View>
  );

  if (!purchasesAllowed)
    return notice(
      t`No plan yet`,
      webPlanLink
        ? t`Plans can't be bought in this app. Choose a plan on the web, then come back and tap Refresh.`
        : t`Plans can't be bought in this app. If you already activated a plan on the web, tap Refresh to continue.`,
      <View style={styles.footer}>
        {webPlanLink ? (
          <NativeActionButton
            label={t`Choose a plan on the web`}
            onPress={() => void openExternalUrl(currentApiBase())}
          />
        ) : null}
        <NativeActionButton
          label={t`Refresh`}
          prominence={webPlanLink ? "secondary" : undefined}
          busy={refresh.pending}
          onPress={() => refresh.run()}
        />
      </View>,
    );

  // A new plan would bill beside the overdue one, so only the billing portal is offered.
  if (paymentOverdue(status) && !dismissible) {
    return notice(
      t`Payment failed`,
      null,
      status.canManage ? (
        <View style={styles.footer}>
          <NativeActionButton
            label={t`Manage billing`}
            busy={portal.pending}
            onPress={() => portal.run()}
          />
        </View>
      ) : null,
    );
  }

  const features: { label: string; ios: string; android: SymbolName; color: string }[] = [
    {
      label: t`Bots with their own computer`,
      ios: "desktopcomputer",
      android: "desktop-outline",
      color: botColors[2],
    },
    {
      label: t`Routines that run while you're away`,
      ios: "clock.arrow.circlepath",
      android: "time-outline",
      color: botColors[5],
    },
    {
      label: t`Web, desktop and mobile apps`,
      ios: "iphone",
      android: "phone-portrait-outline",
      color: botColors[0],
    },
  ];
  const cta = activeSaasPlan?.kind === "credit_pack" ? t`Add credits` : t`Subscribe`;
  const activePlanMinor = activeSaasPlan
    ? activeInterval === "year" && activeSaasPlan.annualPriceMinor !== null
      ? activeSaasPlan.annualPriceMinor
      : (activeSaasPlan.monthlyPriceMinor ?? 0)
    : 0;
  const activePlanFormatted = activeSaasPlan
    ? formatBillingAmount(activePlanMinor, activeSaasPlan.currency, dateLocale)
    : null;
  const terms = activeSaasPlan
    ? activeSaasPlan.kind === "credit_pack"
      ? t`One-time top-up (${ph({ price: activePlanFormatted ?? "" })}). Credits never expire.`
      : activeInterval === "year"
        ? t`Total due today ${ph({ price: activePlanFormatted ?? "" })} (includes GST). Auto-renews yearly.`
        : t`Total due today ${ph({ price: activePlanFormatted ?? "" })} (includes GST). Auto-renews monthly.`
    : null;

  return (
    <View style={[styles.screen, { backgroundColor: tokens.background }, sideInsets]}>
      {topBar}
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="never">
        <View style={styles.hero}>
          <View
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.crew}
          >
            {CREW.map((bot, index) => (
              <View
                key={bot.color}
                style={[styles.crewBot, { zIndex: index === 2 ? 2 : index % 2 }]}
              >
                <BotAvatar
                  color={`${bot.color}::shape_${bot.shape}`}
                  size={bot.size}
                  motion={index === 2 ? "live" : "static"}
                />
              </View>
            ))}
          </View>
          <Text accessibilityRole="header" style={[styles.title, { color: tokens.foreground }]}>
            {t`Put your bots to work`}
          </Text>
          {status.freePeriodEnded ? (
            <>
              <Text style={[styles.lead, { color: tokens.mutedForeground }]}>
                {t`Thanks for being an early user. Running Jeenora Desk in the cloud has real costs, so it's now paid. It's still free if you self-host.`}
              </Text>
              <LegalLink label={t`Self-hosting guide`} url={SELF_HOST_URL} />
            </>
          ) : !dismissible ? (
            <Text style={[styles.lead, { color: tokens.mutedForeground }]}>
              {t`A subscription is required to use Jeenora Desk.`}
            </Text>
          ) : null}
        </View>
        <View style={styles.features}>
          {features.map((feature) => (
            <View key={feature.label} style={styles.feature}>
              <View
                style={[
                  styles.featureIcon,
                  { backgroundColor: translucentColor(feature.color, 0.16) },
                ]}
              >
                <NativeSymbol
                  ios={feature.ios}
                  android={feature.android}
                  size={17}
                  color={feature.color}
                />
              </View>
              <Text style={[styles.featureLabel, { color: tokens.foreground }]}>
                {feature.label}
              </Text>
            </View>
          ))}
        </View>
        <View accessibilityRole="radiogroup" style={styles.plans}>
          {plansQuery.data === undefined && !plansQuery.isError ? null : saasPlans.length === 0 ? (
            <Text style={[styles.lead, { color: tokens.mutedForeground }]}>
              {t`No plans are available right now.`}
            </Text>
          ) : (
            saasPlans.map((item) => {
              const hasAnnual =
                item.kind === "subscription" &&
                item.monthlyPriceMinor !== null &&
                item.annualPriceMinor !== null;
              const itemInterval = hasAnnual ? chosenInterval : "month";
              const priceMinor =
                itemInterval === "year" && item.annualPriceMinor !== null
                  ? item.annualPriceMinor
                  : (item.monthlyPriceMinor ?? 0);
              const formatted = formatBillingAmount(priceMinor, item.currency, dateLocale);
              const priceText =
                item.kind === "credit_pack"
                  ? formatted
                  : itemInterval === "year"
                    ? t`${ph({ price: formatted })} / year`
                    : t`${ph({ price: formatted })} / month`;
              const savings =
                hasAnnual && item.monthlyPriceMinor && item.annualPriceMinor
                  ? Math.round(
                      ((item.monthlyPriceMinor * 12 - item.annualPriceMinor) /
                        (item.monthlyPriceMinor * 12)) *
                        100,
                    )
                  : 0;
              return (
                <PlanCard
                  key={item.id}
                  selected={activeSaasPlan?.id === item.id}
                  onPress={() => setSelectedSaasPlanId(item.id)}
                  title={item.name}
                  price={priceText}
                  badge={
                    itemInterval === "year" && savings > 0
                      ? t`Save ${ph({ percent: savings })}%`
                      : undefined
                  }
                  detail={item.description ?? ""}
                  accessory={
                    hasAnnual ? (
                      <View style={styles.intervalRow}>
                        {(["month", "year"] as const).map((choice) => {
                          const isChoice = itemInterval === choice;
                          return (
                            <Pressable
                              key={choice}
                              accessibilityRole="button"
                              accessibilityState={{ selected: isChoice }}
                              onPress={() => {
                                setSelectedSaasPlanId(item.id);
                                setChosenInterval(choice);
                              }}
                              style={[
                                styles.intervalChip,
                                {
                                  backgroundColor: isChoice ? tokens.primary : tokens.muted,
                                  borderColor: isChoice ? tokens.primary : tokens.border,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.intervalChipLabel,
                                  {
                                    color: isChoice ? tokens.primaryForeground : tokens.foreground,
                                  },
                                ]}
                              >
                                {choice === "year" ? t`Annual` : t`Monthly`}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : undefined
                  }
                />
              );
            })
          )}
        </View>
      </ScrollView>
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: tokens.background,
            borderTopColor: tokens.border,
            paddingBottom: contentBottomInset + 8,
          },
        ]}
      >
        <View style={styles.footer}>
          {status.canManage ? (
            <>
              <NativeActionButton
                label={cta}
                busy={pending}
                disabled={
                  !activeSaasPlan ||
                  (activeSaasPlan.kind === "credit_pack" &&
                    !status?.hostedPlanId &&
                    status?.state !== "active" &&
                    status?.state !== "trialing")
                }
                onPress={choose}
              />
              {terms ? (
                <Text style={[styles.terms, { color: tokens.mutedForeground }]}>{terms}</Text>
              ) : null}
            </>
          ) : (
            <Text style={[styles.terms, { color: tokens.mutedForeground }]}>
              {t`Only the owner of this account can choose a plan.`}
            </Text>
          )}
          <LegalLinks pages={["terms", "privacy", "refunds"]} />
        </View>
      </View>
      {inPageCheckout.modal}
    </View>
  );
}

function PlanCard({
  selected,
  onPress,
  title,
  price,
  detail,
  badge,
  accessory,
}: {
  selected: boolean;
  onPress: () => void;
  title: string;
  /** Text, or a control that picks it with its text as the label read for the plan. */
  price: string | { label: string; control: ReactNode };
  detail: string;
  badge?: string;
  accessory?: ReactNode;
}) {
  const tokens = useMobileTokens();
  return (
    <View
      style={[
        styles.plan,
        {
          backgroundColor: tokens.card,
          borderColor: selected ? tokens.primary : tokens.border,
          borderWidth: selected ? 2 : 1,
          // The thicker border must not shift the content.
          padding: selected ? 15 : 16,
        },
      ]}
    >
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={[title, typeof price === "string" ? price : price.label, badge, detail]
          .filter(Boolean)
          .join(", ")}
        onPress={onPress}
        style={styles.planPress}
      >
        <View style={styles.planHeader}>
          <NativeSymbol
            ios={selected ? "checkmark.circle.fill" : "circle"}
            android={selected ? "checkmark-circle" : "ellipse-outline"}
            size={22}
            color={selected ? tokens.primary : tokens.faintForeground}
          />
          <Text style={[styles.planTitle, { color: tokens.foreground }]}>{title}</Text>
        </View>
        <View style={styles.planBody}>
          <View style={styles.priceRow}>
            {typeof price === "string" ? (
              <Text style={[styles.price, { color: tokens.foreground }]}>{price}</Text>
            ) : null}
            {badge ? (
              <View style={[styles.badge, { backgroundColor: tokens.primary }]}>
                <Text style={[styles.badgeLabel, { color: tokens.primaryForeground }]}>
                  {badge}
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={[styles.planDetail, { color: tokens.mutedForeground }]}>{detail}</Text>
        </View>
      </Pressable>
      {/* Controls sit outside the radio, so VoiceOver can reach each one. */}
      {typeof price === "string" ? null : <View style={styles.planAccessory}>{price.control}</View>}
      {accessory ? <View style={styles.planAccessory}>{accessory}</View> : null}
    </View>
  );
}

function LegalLink({ label, url }: { label: string; url: string }) {
  const tokens = useMobileTokens();
  return (
    <Pressable accessibilityRole="link" hitSlop={8} onPress={() => void openExternalUrl(url)}>
      <Text style={[styles.legalLabel, { color: tokens.mutedForeground }]}>{label}</Text>
    </Pressable>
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
  content: {
    width: "100%",
    maxWidth: FORM_COLUMN_WIDTH,
    alignSelf: "center",
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 28,
  },
  hero: { alignItems: "center", gap: 16 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "600", textAlign: "center" },
  lead: { ...typeScale.body, textAlign: "center" },
  features: { gap: 14 },
  feature: { flexDirection: "row", alignItems: "center", gap: 12 },
  crew: { flexDirection: "row", alignItems: "flex-end", justifyContent: "center", height: 68 },
  crewBot: { marginHorizontal: -5 },
  featureIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  featureLabel: { ...typeScale.body, flex: 1 },
  plans: { gap: 12 },
  plan: { borderRadius: 18, gap: 8 },
  planHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  planTitle: { ...typeScale.cardTitle, flex: 1 },
  planBody: { paddingLeft: 32, gap: 2 },
  planPress: { gap: 8 },
  planAccessory: { marginTop: 6, marginLeft: 32 },
  intervalRow: { flexDirection: "row", gap: 8 },
  intervalChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  intervalChipLabel: { ...typeScale.caption, fontWeight: "600" },
  price: { fontSize: 22, lineHeight: 28, fontWeight: "600" },
  planDetail: typeScale.secondary,
  priceRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  badge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  badgeLabel: { ...typeScale.footnote, fontWeight: "600" },
  footer: {
    gap: 10,
    width: "100%",
    maxWidth: FORM_COLUMN_WIDTH,
    alignSelf: "center",
    paddingHorizontal: 24,
  },
  stickyFooter: { paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  terms: { ...typeScale.caption, textAlign: "center" },
  legalLabel: { ...typeScale.footnote, textDecorationLine: "underline" },
  done: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, paddingHorizontal: 32 },
});
