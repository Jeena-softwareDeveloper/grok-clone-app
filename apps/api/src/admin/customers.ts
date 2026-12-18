import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type {
  AdminCustomerDetail,
  AdminCustomerFilter,
  AdminCustomerRow,
  AdminCustomerSetPlanInput,
} from "@rakazo/contracts";
import {
  creditAccount,
  extendByokFreePeriod,
  FREE_MONTH_DAYS,
  hasBillingAccess,
  publishOrganizationChange,
  reconcileCreditPurchase,
  recordSecurityEvent,
  runAsSystem,
} from "@rakazo/db";
import type { RouterDeps } from "../router.js";

const DAY_MS = 24 * 60 * 60 * 1000;

function derivePlanStatus(
  suspendedAt: Date | null,
  billingStatus: string | null | undefined,
): AdminCustomerRow["planStatus"] {
  if (suspendedAt) return "suspended";
  if (billingStatus === "trialing") return "trialing";
  if (billingStatus === "past_due" || billingStatus === "unpaid") return "past_due";
  if (billingStatus === "canceled") return "canceled";
  if (billingStatus && hasBillingAccess(billingStatus)) return "paid";
  return "free";
}

export async function listAdminCustomers(
  deps: Pick<RouterDeps, "prisma">,
  input?: { filter?: AdminCustomerFilter; search?: string; limit?: number },
): Promise<AdminCustomerRow[]> {
  const filter = input?.filter ?? "all";
  const search = input?.search?.trim().toLowerCase() ?? "";
  const limit = input?.limit ?? 100;
  const thirtyDaysAgo = new Date(Date.now() - 30 * DAY_MS);

  return runAsSystem("list admin customers", async () => {
    const settings = await deps.prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { billingCurrency: true },
    });
    const defaultCurrency = settings?.billingCurrency ?? "inr";

    const searchWhere = search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            {
              members: {
                some: {
                  user: {
                    OR: [
                      { email: { contains: search, mode: "insensitive" as const } },
                      { name: { contains: search, mode: "insensitive" as const } },
                    ],
                  },
                },
              },
            },
          ],
        }
      : undefined;
    const filterWhere =
      filter === "suspended"
        ? { suspendedAt: { not: null } }
        : filter === "trialing"
          ? { suspendedAt: null, billing: { status: "trialing" } }
          : filter === "past_due"
            ? { suspendedAt: null, billing: { status: { in: ["past_due", "unpaid"] } } }
            : filter === "paid"
              ? { suspendedAt: null, billing: { status: "active" } }
              : filter === "free"
                ? {
                    suspendedAt: null,
                    OR: [
                      { billing: { is: null } },
                      {
                        billing: {
                          status: {
                            notIn: ["trialing", "active", "past_due", "unpaid", "canceled"],
                          },
                        },
                      },
                    ],
                  }
                : undefined;
    const orgs = await deps.prisma.organization.findMany({
      take: Math.max(limit, 300),
      orderBy: { createdAt: "desc" },
      where:
        searchWhere && filterWhere
          ? { AND: [searchWhere, filterWhere] }
          : (searchWhere ?? filterWhere),
      select: {
        id: true,
        name: true,
        createdAt: true,
        suspendedAt: true,
        suspendedReason: true,
        billing: {
          select: {
            status: true,
            byokTier: true,
            creditAmountCents: true,
          },
        },
        modelCredits: {
          select: { balanceMicros: true, byokFreeUntil: true },
        },
        members: {
          where: { role: { contains: "owner" } },
          take: 1,
          select: { user: { select: { id: true, name: true, email: true } } },
        },
        spaces: { select: { id: true } },
        paymentRecords: {
          where: { status: { in: ["captured", "partially_refunded", "refunded"] } },
          select: { amountMinor: true, refundedMinor: true, currency: true },
        },
      },
    });

    const orgIds = orgs.map((o) => o.id);
    const spaceIds = orgs.flatMap((o) => o.spaces.map((s) => s.id));

    const [spentEntries, runCounts] = await Promise.all([
      orgIds.length > 0
        ? deps.prisma.modelCreditEntry.groupBy({
            by: ["organizationId"],
            where: {
              organizationId: { in: orgIds },
              createdAt: { gte: thirtyDaysAgo },
              amountMicros: { lt: 0n },
            },
            _sum: { amountMicros: true },
          })
        : [],
      spaceIds.length > 0
        ? deps.prisma.run.groupBy({
            by: ["spaceId"],
            where: { spaceId: { in: spaceIds }, createdAt: { gte: thirtyDaysAgo } },
            _count: { _all: true },
          })
        : [],
    ]);

    const spendByOrg = new Map(
      spentEntries.map((entry) => [
        entry.organizationId,
        Math.max(0, Math.round(Number(-(entry._sum.amountMicros ?? 0n)) / 10_000)),
      ]),
    );
    const runsBySpace = new Map(runCounts.map((r) => [r.spaceId, r._count._all]));

    const rows: AdminCustomerRow[] = [];
    for (const org of orgs) {
      const planStatus = derivePlanStatus(org.suspendedAt, org.billing?.status);
      if (filter !== "all" && planStatus !== filter) continue;
      const owner = org.members[0]?.user ?? null;
      const totalPaidMinor = org.paymentRecords.reduce(
        (sum, p) => sum + Math.max(0, p.amountMinor - p.refundedMinor),
        0,
      );
      const runsLast30d = org.spaces.reduce((sum, s) => sum + (runsBySpace.get(s.id) ?? 0), 0);
      const planTier = org.billing?.creditAmountCents
        ? "Credits"
        : org.billing?.byokTier
          ? org.billing.byokTier
          : org.modelCredits?.byokFreeUntil && org.modelCredits.byokFreeUntil > new Date()
            ? "Complimentary"
            : null;
      rows.push({
        organizationId: org.id,
        organizationName: org.name,
        ownerUserId: owner?.id ?? null,
        ownerName: owner?.name ?? null,
        ownerEmail: owner?.email ?? null,
        planStatus,
        planTier,
        billingStatus: org.billing?.status ?? null,
        creditBalanceCents: Math.round(Number(org.modelCredits?.balanceMicros ?? 0n) / 10_000),
        totalSpent30dCents: spendByOrg.get(org.id) ?? 0,
        totalPaidMinor,
        paymentCurrency: org.paymentRecords[0]?.currency ?? defaultCurrency,
        runsLast30d,
        suspendedAt: org.suspendedAt?.toISOString() ?? null,
        suspendedReason: org.suspendedReason ?? null,
        createdAt: org.createdAt.toISOString(),
      });
      if (rows.length >= limit) break;
    }
    return rows;
  });
}

export async function getAdminCustomerDetail(
  deps: Pick<RouterDeps, "prisma">,
  organizationId: string,
): Promise<AdminCustomerDetail> {
  const [listRow] = await runAsSystem("read admin customer summary", async () => {
    const org = await deps.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true },
    });
    if (!org) throw new ORPCError("NOT_FOUND", { message: "Customer not found" });
    return [org];
  });
  void listRow;

  const thirtyDaysAgo = new Date(Date.now() - 30 * DAY_MS);
  return runAsSystem("read admin customer detail", async () => {
    const settings = await deps.prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { billingCurrency: true },
    });
    const org = await deps.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: {
        id: true,
        name: true,
        createdAt: true,
        suspendedAt: true,
        suspendedReason: true,
        billing: true,
        modelCredits: { select: { balanceMicros: true, byokFreeUntil: true } },
        members: {
          where: { role: { contains: "owner" } },
          take: 1,
          select: { user: { select: { id: true, name: true, email: true } } },
        },
        spaces: { select: { id: true } },
        paymentRecords: { orderBy: { createdAt: "desc" }, take: 25 },
      },
    });
    const spaceIds = org.spaces.map((s) => s.id);
    const [spent30d, runsLast30d, botsCount, creditEntries] = await Promise.all([
      deps.prisma.modelCreditEntry.aggregate({
        where: {
          organizationId,
          createdAt: { gte: thirtyDaysAgo },
          amountMicros: { lt: 0n },
        },
        _sum: { amountMicros: true },
      }),
      spaceIds.length > 0
        ? deps.prisma.run.count({
            where: { spaceId: { in: spaceIds }, createdAt: { gte: thirtyDaysAgo } },
          })
        : 0,
      spaceIds.length > 0 ? deps.prisma.bot.count({ where: { spaceId: { in: spaceIds } } }) : 0,
      deps.prisma.modelCreditEntry.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          source: true,
          amountMicros: true,
          provider: true,
          model: true,
          createdAt: true,
        },
      }),
    ]);

    const owner = org.members[0]?.user ?? null;
    const totalPaidMinor = org.paymentRecords.reduce(
      (sum, p) => sum + Math.max(0, p.amountMinor - p.refundedMinor),
      0,
    );
    return {
      organizationId: org.id,
      organizationName: org.name,
      ownerUserId: owner?.id ?? null,
      ownerName: owner?.name ?? null,
      ownerEmail: owner?.email ?? null,
      planStatus: derivePlanStatus(org.suspendedAt, org.billing?.status),
      planTier: org.billing?.creditAmountCents
        ? "Credits"
        : org.billing?.byokTier
          ? org.billing.byokTier
          : org.modelCredits?.byokFreeUntil && org.modelCredits.byokFreeUntil > new Date()
            ? "Complimentary"
            : null,
      billingStatus: org.billing?.status ?? null,
      creditBalanceCents: Math.round(Number(org.modelCredits?.balanceMicros ?? 0n) / 10_000),
      totalSpent30dCents: Math.max(
        0,
        Math.round(Number(-(spent30d._sum.amountMicros ?? 0n)) / 10_000),
      ),
      totalPaidMinor,
      paymentCurrency: org.paymentRecords[0]?.currency ?? settings?.billingCurrency ?? "inr",
      runsLast30d,
      suspendedAt: org.suspendedAt?.toISOString() ?? null,
      suspendedReason: org.suspendedReason ?? null,
      createdAt: org.createdAt.toISOString(),
      customerId: org.billing?.customerId ?? null,
      trialEndsAt: org.billing?.trialEndsAt?.toISOString() ?? null,
      currentPeriodEndsAt: org.billing?.currentPeriodEndsAt?.toISOString() ?? null,
      cancelAtPeriodEnd: org.billing?.cancelAtPeriodEnd ?? false,
      botsCount,
      payments: org.paymentRecords.map((p) => ({
        id: p.id,
        provider: p.provider,
        providerPaymentId: p.providerPaymentId,
        amountMinor: p.amountMinor,
        refundedMinor: p.refundedMinor,
        currency: p.currency,
        status: p.status,
        kind: p.kind,
        createdAt: p.createdAt.toISOString(),
      })),
      recentCreditEntries: creditEntries.map((entry) => ({
        id: entry.id,
        source: entry.source,
        amountCents: Math.round(Number(entry.amountMicros) / 10_000),
        provider: entry.provider,
        model: entry.model,
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  });
}

export async function adjustAdminCustomerCredits(
  deps: Pick<RouterDeps, "prisma"> & { realtime?: RealtimeFanout },
  actor: { userId: string; spaceId: string },
  input: { organizationId: string; deltaCents: number; reason: string },
): Promise<{ ok: true; newBalanceCents: number }> {
  if (input.deltaCents === 0) {
    throw new ORPCError("BAD_REQUEST", { message: "Adjustment cannot be zero" });
  }
  const account = await runAsSystem("adjust customer credits", async () => {
    const org = await deps.prisma.organization.findUnique({
      where: { id: input.organizationId },
      select: { id: true },
    });
    if (!org) throw new ORPCError("NOT_FOUND", { message: "Customer not found" });

    if (input.deltaCents > 0) {
      await reconcileCreditPurchase(deps.prisma, input.organizationId, {
        id: `admin_adj:${randomUUID()}`,
        amountCents: input.deltaCents,
      });
      await deps.prisma.modelCreditAccount.updateMany({
        where: { organizationId: input.organizationId, mode: null },
        data: { mode: "credits" },
      });
    } else {
      await creditAccount(deps.prisma, input.organizationId);
      const current = await deps.prisma.modelCreditAccount.findUniqueOrThrow({
        where: { organizationId: input.organizationId },
        select: { balanceMicros: true },
      });
      const deductMicros = BigInt(Math.abs(input.deltaCents)) * 10_000n;
      const clampedDebit =
        current.balanceMicros > deductMicros
          ? deductMicros
          : Math.max(0, Number(current.balanceMicros));
      const actualDebitMicros =
        typeof clampedDebit === "bigint" ? clampedDebit : BigInt(clampedDebit);
      if (actualDebitMicros > 0n) {
        const source = `admin_debit:${randomUUID()}`;
        await deps.prisma.$transaction(async (tx) => {
          await tx.modelCreditEntry.create({
            data: {
              organizationId: input.organizationId,
              source,
              amountMicros: -actualDebitMicros,
            },
          });
          await tx.modelCreditAccount.update({
            where: { organizationId: input.organizationId },
            data: { balanceMicros: { decrement: actualDebitMicros } },
          });
        });
      }
    }

    await deps.prisma.billingAuditEvent.create({
      data: {
        source: `admin_credit_adj:${randomUUID()}`,
        kind: "admin_credit_adjustment",
        organizationId: input.organizationId,
        userId: actor.userId,
        amountMicros: BigInt(input.deltaCents) * 10_000n,
        details: { reason: input.reason, adminUserId: actor.userId },
      },
    });

    return deps.prisma.modelCreditAccount.findUniqueOrThrow({
      where: { organizationId: input.organizationId },
      select: { balanceMicros: true },
    });
  });

  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: {
      action: "admin.customers.adjustCredits",
      organizationId: input.organizationId,
      deltaCents: input.deltaCents,
    },
  });
  await publishOrganizationChange(deps.prisma, deps.realtime, input.organizationId);
  return { ok: true, newBalanceCents: Math.round(Number(account.balanceMicros) / 10_000) };
}

export async function setAdminCustomerPlan(
  deps: Pick<RouterDeps, "prisma"> & { realtime?: RealtimeFanout },
  actor: { userId: string; spaceId: string },
  input: AdminCustomerSetPlanInput,
): Promise<{ ok: true }> {
  await runAsSystem("assign complimentary customer plan", async () => {
    const org = await deps.prisma.organization.findUnique({
      where: { id: input.organizationId },
      select: { id: true },
    });
    if (!org) throw new ORPCError("NOT_FOUND", { message: "Customer not found" });

    if (input.freeMonths > 0 || input.bonusCreditCents > 0) {
      // free_byok_tiers references model_credit_accounts(organizationId), so create it first.
      const account = await creditAccount(deps.prisma, input.organizationId);
      if (input.freeMonths > 0) {
        await extendByokFreePeriod(
          deps.prisma,
          input.organizationId,
          input.freeMonths * FREE_MONTH_DAYS,
          input.tier ?? "pro",
        );
        if (
          account.mode === null &&
          account.balanceMicros <= 0n &&
          input.bonusCreditCents === 0
        ) {
          await deps.prisma.modelCreditAccount.updateMany({
            where: { organizationId: input.organizationId, mode: null },
            data: { mode: "byok" },
          });
        }
      }
      if (input.bonusCreditCents > 0) {
        await reconcileCreditPurchase(deps.prisma, input.organizationId, {
          id: `admin_plan_bonus:${randomUUID()}`,
          amountCents: input.bonusCreditCents,
        });
        await deps.prisma.modelCreditAccount.updateMany({
          where: { organizationId: input.organizationId, mode: null },
          data: { mode: "credits" },
        });
      }
    }
  });
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: { action: "admin.customers.setPlan", ...input },
  });
  await publishOrganizationChange(deps.prisma, deps.realtime, input.organizationId);
  return { ok: true };
}

export async function setAdminCustomerSuspended(
  deps: Pick<RouterDeps, "prisma"> & { realtime?: RealtimeFanout },
  actor: { userId: string; spaceId: string },
  input: { organizationId: string; suspended: boolean; reason?: string },
): Promise<{ ok: true }> {
  await runAsSystem("update customer suspension status", () =>
    deps.prisma.organization.update({
      where: { id: input.organizationId },
      data: {
        suspendedAt: input.suspended ? new Date() : null,
        suspendedReason: input.suspended ? (input.reason ?? "Suspended by admin") : null,
      },
    }),
  );
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: {
      action: "admin.customers.setSuspended",
      organizationId: input.organizationId,
      suspended: input.suspended,
    },
  });
  await publishOrganizationChange(deps.prisma, deps.realtime, input.organizationId);
  return { ok: true };
}
