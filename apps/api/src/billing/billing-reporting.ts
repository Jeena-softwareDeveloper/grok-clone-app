import type {
  BillingProvider,
  BillingSubscriptionSnapshot,
  ProductAnalytics,
} from "@rakazo/adapter-kit";
import type { BillingAccount, PrismaClient } from "@rakazo/db";
import { organizationOwnerId } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { planTerms, subscriptionStarted } from "./byok-terms.js";
import { trialOutcome } from "./trial-outcome.js";

export function createBillingReporter(deps: {
  prisma: PrismaClient;
  provider: Pick<BillingProvider, "firstPaymentAt">;
  analytics?: ProductAnalytics;
}) {
  const { prisma, provider, analytics } = deps;

  async function reportCancellation(previous: BillingAccount, live: BillingSubscriptionSnapshot) {
    if (
      !analytics ||
      !(live.cancellationReason || live.cancellationComment) ||
      (live.cancellationReason === (previous.cancellationReason ?? undefined) &&
        live.cancellationComment === (previous.cancellationComment ?? undefined))
    )
      return;
    const owner = await organizationOwnerId(prisma, previous.organizationId);
    if (!owner) return;
    analytics.capture(owner, {
      name: "subscription_cancel_feedback",
      billingCustomerId: previous.customerId,
      ...(live.cancellationReason ? { reason: live.cancellationReason } : {}),
      commented: Boolean(live.cancellationComment),
    });
    analytics.setPersonProperties(owner, { billingCustomerId: previous.customerId });
  }

  async function reportPlanChange(previous: BillingAccount, live: BillingSubscriptionSnapshot) {
    const same = live.subscriptionId === previous.subscriptionId;
    const started = subscriptionStarted(previous, live);
    const outcome = same ? trialOutcome(previous, live) : null;
    const firstPaidAt = previous.paidAt ? null : live.paidAt;
    const terms = planTerms(live);
    if (!analytics || !terms || !(started || outcome || firstPaidAt)) return;
    const owner = await organizationOwnerId(prisma, previous.organizationId);
    if (!owner) return;
    const billing = { ...terms, billingCustomerId: previous.customerId };
    const id = live.subscriptionId;
    if (firstPaidAt) {
      const firstPaymentAt = provider.firstPaymentAt
        ? await bestEffort("first subscription payment date", provider.firstPaymentAt(id))
        : firstPaidAt;
      analytics.capture(
        owner,
        {
          name: "subscription_first_paid",
          ...billing,
          ...(firstPaymentAt ? {} : { paymentDateEstimated: true }),
        },
        { id: previous.organizationId, at: firstPaymentAt ?? firstPaidAt },
      );
    }
    if (started)
      analytics.capture(
        owner,
        { name: "subscription_started", ...billing, trial: live.status === "trialing" },
        { id, at: live.currentPeriodStartsAt ?? new Date() },
      );
    else if (outcome === "recovered")
      analytics.capture(
        owner,
        { name: "payment_recovered", ...billing },
        { id, at: live.paidAt ?? new Date() },
      );
    else if (outcome)
      analytics.capture(
        owner,
        { name: "trial_ended", ...billing, converted: outcome === "paid", outcome },
        { id, at: live.trialEndsAt ?? new Date() },
      );
    analytics.setPersonProperties(owner, { billingCustomerId: previous.customerId });
  }

  async function reportCreditsConnected(organizationId: string) {
    if (!analytics) return;
    const waiting = await prisma.user.findFirst({
      where: {
        pendingCreditsConnect: { not: null },
        members: { some: { organizationId, role: { contains: "owner" } } },
      },
      select: { id: true, pendingCreditsConnect: true },
    });
    const attempt = waiting?.pendingCreditsConnect;
    if (!waiting || !attempt) return;
    const taken = await prisma.user.updateMany({
      where: { id: waiting.id, pendingCreditsConnect: attempt },
      data: { pendingCreditsConnect: null },
    });
    if (taken.count === 1)
      analytics.capture(waiting.id, { name: "model_connected", method: "credits", attempt });
  }

  return { reportCancellation, reportPlanChange, reportCreditsConnected };
}
