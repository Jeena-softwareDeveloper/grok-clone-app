import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { isCancelledTrial } from "@rakazo/contracts";
import { ownKeySubscriptionCents, subscribedTier } from "@rakazo/core";
import { formatBillingAmount, formatBillingDate } from "@rakazo/i18n/billing";
import { computerUsageDetails, tierComputerDescription } from "@rakazo/i18n/computer-usage";
import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, Share, StyleSheet } from "react-native";
import { PlatformTokenRows } from "../../components/settings/platform-token-rows";
import {
  SettingsGroup,
  SettingsRow,
  useStackedSettings,
} from "../../components/settings/settings-group";
import { selectedSpaceId } from "../../lib/api/api";
import { currentPlan, planEndsAt } from "../../lib/billing/billing";
import { rememberReferral } from "../../lib/billing/referral";
import { useDateLocale } from "../../lib/i18n/i18n";
import { useSideInsets } from "../../lib/layout/side-insets";
import { formRead, rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";

export default function BillingScreen() {
  const sideInsets = useSideInsets();
  const stacked = useStackedSettings();
  const { t } = useLingui();
  const locale = useDateLocale();
  // This screen shows the Space it opened in; its reads stay there.
  const [space] = useState(() => selectedSpaceId() ?? undefined);
  // What is offered here depends on the status as it is now, so each visit reads it afresh.
  const me = useScreenQuery(formRead(rpcQuery("me"))).data;
  const hostedOnly = me?.saasMode === "hosted_only";
  const statusRead = formRead(
    rpcQuery(
      me?.saasMode === "hosted_only" ? "billing/refresh" : "billing/status",
      undefined,
      space,
    ),
  );
  const statusQuery = useScreenQuery(statusRead);
  const status = (statusQuery.isFetchedAfterMount && statusQuery.data) || null;
  const [showComputerUsage, setShowComputerUsage] = useState(false);
  const usageRead = rpcQuery("billing/computerUsage", undefined, space);
  const computerUsage = useScreenQuery(usageRead, {
    enabled: showComputerUsage && status?.canManage === true && status.computerHoursLeft != null,
  });
  useEffect(() => {
    if (!status) return;
    rememberReferral(space ?? null, status.referral);
  }, [status, space]);
  const { error: readError, errorUpdatedAt } = statusQuery;
  // A read that fails after leaving the screen must not alert over the page now shown.
  const focused = useRef(false);
  focused.current = useIsFocused();
  useEffect(() => {
    if (readError && focused.current) Alert.alert(t`Could not load billing`);
  }, [readError, errorUpdatedAt, t]);
  if (!status) return null;
  const usageDetails =
    status.canManage && showComputerUsage ? computerUsageDetails(computerUsage, locale) : null;
  const usd = (cents: number) =>
    formatBillingAmount(cents, (me?.billingCurrency ?? "usd").toLowerCase(), locale);
  const formatDate = (iso: string) => formatBillingDate(iso, locale);

  const plan = currentPlan(status);
  const endsAt = planEndsAt(status);
  const ownKeyCents = ownKeySubscriptionCents(status);
  const recurring = Boolean(
    status.monthlyAmountCents && !["none", "canceled", "incomplete"].includes(status.state),
  );
  const credits = status.funding === "credits" || (status.balanceUsd ?? 0) > 0 || status.canManage;
  const referral = status.referral;
  const trialEnding = status.state === "trialing" && !status.cancelAtPeriodEnd;
  const cancelledTrial = isCancelledTrial(status);
  const currentTier = ownKeyCents ? subscribedTier(status) : undefined;
  return (
    <ScrollView
      style={sideInsets}
      contentContainerStyle={[styles.content, stacked && styles.compactContent]}
      contentInsetAdjustmentBehavior="automatic"
    >
      <SettingsGroup>
        <SettingsRow
          title={t`Plan`}
          detail={
            ownKeyCents
              ? status.byokInterval === "year"
                ? t`${ph({ price: usd(ownKeyCents) })} / year`
                : t`${ph({ price: usd(ownKeyCents) })} / month`
              : undefined
          }
          value={
            hostedOnly && status.hostedPlanName
              ? status.hostedPlanName
              : status.state === "trialing" || status.byokFreeUntil
                ? t`Free trial`
                : plan === "byok"
                  ? hostedOnly
                    ? t`Subscription`
                    : t`Your subscription or API key`
                  : plan === "credits"
                    ? status.planUsage
                      ? t`AI included`
                      : t`Jeenora Desk credits`
                    : t`None`
          }
        />
        {currentTier ? (
          <SettingsRow title={currentTier.name} detail={tierComputerDescription(currentTier)} />
        ) : null}
        {endsAt ? (
          <SettingsRow
            title={status.cancelAtPeriodEnd ? t`Ends` : t`Free until`}
            value={formatDate(endsAt)}
          />
        ) : hostedOnly && status.hostedPlanName ? (
          <SettingsRow title={t`Active`} />
        ) : status.access && status.currentPeriodEndsAt ? (
          <SettingsRow title={t`Renews`} value={formatDate(status.currentPeriodEndsAt)} />
        ) : null}
      </SettingsGroup>
      {status.platformTokens ? <PlatformTokenRows tokens={status.platformTokens} /> : null}
      {hostedOnly &&
      status.platformTokens &&
      status.platformTokens.weekUsedPercent === undefined &&
      status.platformTokens.monthUsedPercent === undefined ? (
        <SettingsGroup>
          <SettingsRow title={t`No plan is active.`} />
        </SettingsGroup>
      ) : null}
      {status.computerHoursLeft != null && !status.platformTokens ? (
        <SettingsGroup
          footer={
            trialEnding
              ? t`Trials get fewer hours to prevent abuse.`
              : cancelledTrial
                ? t`Cancelled trials have no computer hours.`
                : undefined
          }
        >
          <SettingsRow title={t`Computer hours left`} value={String(status.computerHoursLeft)} />
          {status.computerHoursResetAt ? (
            <SettingsRow title={t`Resets`} value={formatDate(status.computerHoursResetAt)} />
          ) : null}
          {status.canManage ? (
            <SettingsRow
              title={
                status.standardComputerHours ? t`Standard hours by computer` : t`Hours by computer`
              }
              chevron={showComputerUsage ? "down" : "right"}
              accessibilityState={{ expanded: showComputerUsage }}
              onPress={() => setShowComputerUsage((open) => !open)}
            />
          ) : null}
          {usageDetails?.rows.map((row) => (
            <SettingsRow key={row.id} title={row.label} value={row.hours} />
          ))}
          {usageDetails?.message ? <SettingsRow title={usageDetails.message} /> : null}
        </SettingsGroup>
      ) : null}
      {referral ? (
        <SettingsGroup footer={t`Get a free month for each friend who starts a trial.`}>
          <SettingsRow
            title={t`Invite friends`}
            detail={
              referral.rewards === 0
                ? undefined
                : referral.rewards === 1
                  ? t`1 free month earned`
                  : t`${ph({ count: referral.rewards })} free months earned`
            }
            chevron="right"
            onPress={() => void Share.share({ message: referral.url }).catch(() => undefined)}
          />
        </SettingsGroup>
      ) : null}
      {credits && !hostedOnly && !status.platformTokens ? (
        <SettingsGroup
          label={status.planUsage ? t`AI usage` : t`Credits`}
          footer={
            status.planUsage
              ? status.cancelAtPeriodEnd
                ? t`Ends ${ph({ date: formatDate(status.planUsage.resetsAt) })}`
                : t`Resets ${ph({ date: formatDate(status.planUsage.resetsAt) })}`
              : recurring
                ? t`Monthly credits expire at renewal. Top-ups do not expire.`
                : undefined
          }
        >
          {status.planUsage ? (
            <>
              <SettingsRow
                title={t`Used this month`}
                value={t`${ph({ percent: Math.round(status.planUsage.usedPercent) })}%`}
              />
              {status.planUsage.extraUsd ? (
                <SettingsRow
                  title={t`Extra usage left`}
                  value={new Intl.NumberFormat(locale, {
                    style: "currency",
                    currency: (me?.billingCurrency ?? "usd").toUpperCase(),
                  }).format(status.planUsage.extraUsd)}
                />
              ) : null}
            </>
          ) : (
            <SettingsRow
              title={t`Available credits`}
              value={new Intl.NumberFormat(locale, {
                style: "currency",
                currency: (me?.billingCurrency ?? "usd").toUpperCase(),
              }).format(status.balanceUsd ?? 0)}
            />
          )}
        </SettingsGroup>
      ) : null}
      {hostedOnly && status.recentPayments?.length ? (
        <SettingsGroup>
          {status.recentPayments.map((payment) => (
            <SettingsRow
              key={payment.id}
              title={payment.planName ?? t`Extra credits`}
              detail={`${formatDate(payment.createdAt)} ${
                payment.status === "captured"
                  ? t`Paid`
                  : payment.status === "partially_refunded"
                    ? t`Partially refunded`
                    : payment.status === "refunded"
                      ? t`Refunded`
                      : payment.status === "pending"
                        ? t`Pending`
                        : payment.status === "failed"
                          ? t`Failed`
                          : payment.status
              }`}
              value={formatBillingAmount(payment.amountMinor, payment.currency, locale)}
            />
          ))}
        </SettingsGroup>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 28 },
  compactContent: { paddingHorizontal: 8 },
});
