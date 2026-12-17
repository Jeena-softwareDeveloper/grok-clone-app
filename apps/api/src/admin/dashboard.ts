import type { AdminDashboardSummary } from "@rakazo/contracts";
import { hasBillingAccess, runAsSystem } from "@rakazo/db";
import type { RouterDeps } from "../router.js";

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
          suspendedAt: true,
          billing: { select: { status: true, byokTier: true, creditAmountCents: true } },
          modelCredits: { select: { balanceMicros: true } },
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

    let paidCustomers = 0;
    let trialingCustomers = 0;
    let freeUsers = 0;
    let pastDueCustomers = 0;
    let suspendedOrganizations = 0;

    for (const org of orgs) {
      if (org.suspendedAt) {
        suspendedOrganizations += 1;
        continue;
      }
      const status = org.billing?.status ?? null;
      if (status === "trialing") trialingCustomers += 1;
      else if (status && hasBillingAccess(status)) paidCustomers += 1;
      else if (status === "past_due" || status === "unpaid") pastDueCustomers += 1;
      else freeUsers += 1;
    }

    let totalRevenueMinor = 0;
    let revenueLast30dMinor = 0;
    let refundedLast30dMinor = 0;

    for (const pay of payments) {
      if (pay.status === "failed" || pay.status === "pending") continue;
      const net = Math.max(0, pay.amountMinor - pay.refundedMinor);
      totalRevenueMinor += net;
      if (pay.createdAt >= thirtyDaysAgo) {
        revenueLast30dMinor += net;
        refundedLast30dMinor += pay.refundedMinor;
      }
    }

    const userEmailByOrg = new Map(orgs.map((o) => [o.id, o.members[0]?.user.email ?? ""]));

    const recentCustomers = orgs.slice(0, 6).map((org) => {
      const status = org.suspendedAt
        ? "suspended"
        : (org.billing?.status ??
          (org.modelCredits && org.modelCredits.balanceMicros > 0n ? "free" : "free"));
      const planLabel = org.billing?.creditAmountCents
        ? "Credits"
        : org.billing?.byokTier
          ? org.billing.byokTier.toUpperCase()
          : settings?.freeTierEnabled
            ? "Starter"
            : "Unpaid";
      return {
        organizationId: org.id,
        name: org.name,
        ownerEmail: org.members[0]?.user.email ?? "",
        planLabel,
        status,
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
      paidCustomers,
      trialingCustomers,
      freeUsers,
      pastDueCustomers,
      suspendedOrganizations,
      currency: settings?.billingCurrency ?? "inr",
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
