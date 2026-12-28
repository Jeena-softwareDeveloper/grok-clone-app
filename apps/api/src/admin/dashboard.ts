import type { AdminDashboardSummary } from "@rakazo/contracts";
import { organizationPlans, runAsSystem } from "@rakazo/db";
import type { RouterDeps } from "../router.js";
import { CUSTOMER_PLAN_SELECT, customerPlan, netPaidMinor } from "./customers.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getAdminDashboardSummary(
  deps: Pick<RouterDeps, "prisma" | "billing">,
): Promise<AdminDashboardSummary> {
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS);
  const oneDayAgo = new Date(now.getTime() - DAY_MS);

  return runAsSystem("read admin dashboard summary", async () => {
    const [
      totalUsers,
      newUsersLast7d,
      settings,
      orgs,
      runsLast24h,
      failedRunsLast24h,
      activeAiCredentials,
      payments,
      usageEntries30d,
      creditTotals,
    ] = await Promise.all([
      deps.prisma.user.count(),
      deps.prisma.user.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
      deps.prisma.deploymentSettings.findUnique({
        where: { id: "default" },
        select: {
          saasMode: true,
          freeTierEnabled: true,
          billingProvider: true,
          billingCurrency: true,
        },
      }),
      deps.prisma.organization.findMany({
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          createdAt: true,
          ...CUSTOMER_PLAN_SELECT,
          members: {
            where: { role: { contains: "owner" } },
            take: 1,
            select: { user: { select: { email: true } } },
          },
        },
      }),
      deps.prisma.run.count({ where: { createdAt: { gte: oneDayAgo } } }),
      deps.prisma.run.count({ where: { createdAt: { gte: oneDayAgo }, status: "failed" } }),
      deps.prisma.deploymentCredential.count({
        where: { category: "ai_model", enabled: true },
      }),
      deps.prisma.billingPaymentRecord.findMany({
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          amountMinor: true,
          refundedMinor: true,
          currency: true,
          status: true,
          createdAt: true,
          organizationId: true,
          customerId: true,
          userId: true,
        },
      }),
      deps.prisma.modelCreditEntry.aggregate({
        where: { createdAt: { gte: thirtyDaysAgo }, amountMicros: { lt: 0n } },
        _sum: { amountMicros: true },
      }),
      deps.prisma.modelCreditAccount.aggregate({
        _sum: { balanceMicros: true },
      }),
    ]);

    const counts = {
      paid: 0,
      trialing: 0,
      complimentary: 0,
      past_due: 0,
      canceled: 0,
      free: 0,
      suspended: 0,
    };
    const resolved = await organizationPlans(
      deps.prisma,
      orgs.map((org) => org.id),
      now,
    );
    const plans = new Map(orgs.map((org) => [org.id, customerPlan(resolved.get(org.id))]));
    for (const plan of plans.values()) counts[plan.planStatus] += 1;

    const currency = settings?.billingCurrency ?? "inr";
    const recent = payments.filter((pay) => pay.createdAt >= thirtyDaysAgo);
    const totalRevenueMinor = netPaidMinor(payments, currency);
    const revenueLast30dMinor = netPaidMinor(recent, currency);
    const refundedLast30dMinor = recent.reduce(
      (sum, pay) =>
        pay.currency.toLowerCase() === currency.toLowerCase() ? sum + pay.refundedMinor : sum,
      0,
    );

    const userEmailByOrg = new Map(orgs.map((o) => [o.id, o.members[0]?.user.email ?? ""]));

    const recentCustomers = orgs.slice(0, 6).map((org) => {
      const plan = plans.get(org.id) ?? customerPlan(undefined);
      const planLabel = plan.planTier
        ? plan.planTier === "credits"
          ? "Credits"
          : plan.planTier.toUpperCase()
        : settings?.freeTierEnabled
          ? "Starter"
          : "Unpaid";
      return {
        organizationId: org.id,
        name: org.name,
        ownerEmail: org.members[0]?.user.email ?? "",
        planLabel,
        status: plan.planStatus,
        creditBalanceCents: Math.round(Number(org.modelCredits?.balanceMicros ?? 0n) / 10_000),
        createdAt: org.createdAt.toISOString(),
      };
    });

    const recentPayments = payments.slice(0, 6).map((pay) => ({
      id: pay.id,
      customerEmail: (pay.organizationId && userEmailByOrg.get(pay.organizationId)) || null,
      amountMinor: pay.amountMinor,
      currency: pay.currency,
      status: pay.status,
      createdAt: pay.createdAt.toISOString(),
    }));

    const burnMicros = usageEntries30d._sum.amountMicros ?? 0n;
    const outstandingMicros = creditTotals._sum.balanceMicros ?? 0n;

    return {
      totalUsers,
      newUsersLast7d,
      paidCustomers: counts.paid,
      trialingCustomers: counts.trialing,
      complimentaryCustomers: counts.complimentary,
      freeUsers: counts.free + counts.canceled,
      pastDueCustomers: counts.past_due,
      suspendedOrganizations: counts.suspended,
      currency,
      totalRevenueMinor,
      revenueLast30dMinor,
      refundedLast30dMinor,
      outstandingCreditCents: Math.max(0, Math.round(Number(outstandingMicros) / 10_000)),
      aiSpendLast30dCents: Math.max(0, Math.round(Number(-burnMicros) / 10_000)),
      runsLast24h,
      failedRunsLast24h,
      activeAiCredentials,
      activeBillingProvider: settings?.billingProvider ?? deps.billing?.providerId ?? null,
      saasMode: settings?.saasMode === "hosted_only" ? "hosted_only" : "byok",
      freeTierEnabled: settings?.freeTierEnabled === true,
      recentCustomers,
      recentPayments,
    };
  });
}
