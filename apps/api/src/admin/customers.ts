import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type { RealtimeFanout } from "@rakazo/adapter-kit";
import { emailLocale, planGrantEmail } from "@rakazo/auth";
import type {
  AdminCustomerDetail,
  AdminCustomerFilter,
  AdminCustomerRow,
  AdminCustomerSetPlanInput,
  ByokTier,
} from "@rakazo/contracts";
import { BYOK_TIERS } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { OrganizationPlan, Prisma } from "@rakazo/db";
import {
  cancelSuspendedOrganizationRuns,
  creditAccount,
  currentPlatformTokenRates,
  extendByokFreePeriod,
  FREE_MONTH_DAYS,
  hostedPlatformTokenUsage,
  organizationPlan,
  organizationPlans,
  publishOrganizationChange,
  reconcileCreditPurchase,
  recordSecurityEvent,
  runAsSystem,
} from "@rakazo/db";
import { deleteOperatorAccount } from "../account/operator-account-deletion.js";
import { isAdmin } from "../auth/admins.js";
import type { RouterDeps } from "../router.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const PAST_DUE_STATUSES = ["past_due", "unpaid"];
/** Subscription states that decide the plan ahead of a complimentary grant. */
const SUBSCRIBED_STATUSES = ["trialing", "active", ...PAST_DUE_STATUSES];
const REVENUE_PAYMENT_STATUSES = ["captured", "partially_refunded", "refunded"];

export const CUSTOMER_PLAN_SELECT = {
  suspendedAt: true,
  billing: { select: { status: true, trialEndsAt: true, currentPeriodEndsAt: true } },
  modelCredits: { select: { balanceMicros: true } },
} as const;

/** The plan a customer has now, as the admin pages show it. */
export function customerPlan(
  plan: OrganizationPlan | undefined,
): Pick<AdminCustomerRow, "planStatus" | "planTier" | "compExpiresAt"> {
  return {
    planStatus: plan?.status ?? "free",
    planTier: plan?.tier ?? null,
    compExpiresAt: plan?.grantEndsAt?.toISOString() ?? null,
  };
}

/** Narrows the query to the filter; rows are still checked against `customerPlan`. */
function planFilterWhere(
  filter: AdminCustomerFilter,
  now: Date,
  hosted: boolean,
): Prisma.OrganizationWhereInput | undefined {
  const comp = { modelCredits: { is: { byokFreeUntil: { gt: now } } } };
  const billingIn = (statuses: string[]) => ({ billing: { is: { status: { in: statuses } } } });
  if (hosted) {
    // Prepaid payments set hosted plans, and a lapsed prepaid period leaves its status active.
    const prepaid = {
      paymentRecords: {
        some: {
          status: { in: ["captured", "partially_refunded"] },
          createdAt: { gt: new Date(now.getTime() - 366 * DAY_MS) },
        },
      },
    };
    if (filter === "paid") return { suspendedAt: null, OR: [billingIn(["active"]), prepaid] };
    if (filter === "complimentary") return { suspendedAt: null, ...comp };
    if (filter === "free") return { suspendedAt: null, NOT: comp };
  }
  switch (filter) {
    case "all":
      return undefined;
    case "suspended":
      return { suspendedAt: { not: null } };
    case "paid":
      return { suspendedAt: null, ...billingIn(["active"]) };
    case "trialing":
      return { suspendedAt: null, ...billingIn(["trialing"]) };
    case "past_due":
      return { suspendedAt: null, ...billingIn(PAST_DUE_STATUSES) };
    case "complimentary":
      return { suspendedAt: null, ...comp, NOT: billingIn(SUBSCRIBED_STATUSES) };
    case "free":
      return { suspendedAt: null, NOT: [billingIn([...SUBSCRIBED_STATUSES, "canceled"]), comp] };
  }
}

/** Net payments in the deployment's billing currency, so totals never mix currencies. */
export function netPaidMinor(
  payments: readonly {
    amountMinor: number;
    refundedMinor: number;
    currency: string;
    status: string;
  }[],
  currency: string,
): number {
  return payments.reduce(
    (sum, p) =>
      REVENUE_PAYMENT_STATUSES.includes(p.status) &&
      p.currency.toLowerCase() === currency.toLowerCase()
        ? sum + Math.max(0, p.amountMinor - p.refundedMinor)
        : sum,
    0,
  );
}

export async function listAdminCustomers(
  deps: Pick<RouterDeps, "prisma">,
  input?: { filter?: AdminCustomerFilter; search?: string; limit?: number },
): Promise<AdminCustomerRow[]> {
  const filter = input?.filter ?? "all";
  const search = input?.search?.trim().toLowerCase() ?? "";
  const limit = input?.limit ?? 100;
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS);

  return runAsSystem("list admin customers", async () => {
    const settings = await deps.prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { billingCurrency: true, saasMode: true },
    });
    const currency = settings?.billingCurrency ?? "inr";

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
    const filterWhere = planFilterWhere(filter, now, settings?.saasMode === "hosted_only");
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
        suspendedReason: true,
        ...CUSTOMER_PLAN_SELECT,
        members: {
          where: { role: { contains: "owner" } },
          take: 1,
          select: { user: { select: { id: true, name: true, email: true } } },
        },
        spaces: { select: { id: true } },
        paymentRecords: {
          where: { status: { in: REVENUE_PAYMENT_STATUSES } },
          select: { amountMinor: true, refundedMinor: true, currency: true, status: true },
        },
      },
    });

    const orgIds = orgs.map((o) => o.id);
    const spaceIds = orgs.flatMap((o) => o.spaces.map((s) => s.id));

    const [spentEntries, runCounts, plans] = await Promise.all([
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
      organizationPlans(deps.prisma, orgIds, now),
    ]);

    const spendByOrg = new Map(
      spentEntries.map((entry) => [
        entry.organizationId,
        Math.max(0, Math.round(Number(-(entry._sum.amountMicros ?? 0n)) / 10_000)),
      ]),
    );
    const runsBySpace = new Map(runCounts.map((r) => [r.spaceId, r._count._all]));

    const rows: AdminCustomerRow[] = [];
    const planEnds = new Map<string, string | null>();
    for (const org of orgs) {
      const resolved = plans.get(org.id);
      const plan = customerPlan(resolved);
      if (filter !== "all" && plan.planStatus !== filter) continue;
      const endsAt =
        plan.planStatus === "complimentary"
          ? plan.compExpiresAt
          : plan.planStatus === "trialing"
            ? (org.billing?.trialEndsAt?.toISOString() ?? null)
            : plan.planStatus === "paid" || plan.planStatus === "past_due"
              ? ((org.billing?.currentPeriodEndsAt ?? resolved?.period?.end)?.toISOString() ?? null)
              : null;
      planEnds.set(org.id, endsAt);
      const owner = org.members[0]?.user ?? null;
      const runsLast30d = org.spaces.reduce((sum, s) => sum + (runsBySpace.get(s.id) ?? 0), 0);
      rows.push({
        organizationId: org.id,
        organizationName: org.name,
        ownerUserId: owner?.id ?? null,
        ownerName: owner?.name ?? null,
        ownerEmail: owner?.email ?? null,
        ...plan,
        billingStatus: org.billing?.status ?? null,
        creditBalanceCents: Math.round(Number(org.modelCredits?.balanceMicros ?? 0n) / 10_000),
        totalSpent30dCents: spendByOrg.get(org.id) ?? 0,
        totalPaidMinor: netPaidMinor(org.paymentRecords, currency),
        paymentCurrency: currency,
        runsLast30d,
        suspendedAt: org.suspendedAt?.toISOString() ?? null,
        suspendedReason: org.suspendedReason ?? null,
        createdAt: org.createdAt.toISOString(),
      });
      if (rows.length >= limit) break;
    }
    for (const row of rows) {
      row.planEndsAt = planEnds.get(row.organizationId) ?? null;
      const usage = await hostedPlatformTokenUsage(deps.prisma, row.organizationId, now);
      row.remainingTokens = usage.remainingTokens;
      row.usedTokens = usage.usedTokens;
      row.grantedTokens = usage.grantedTokens;
    }
    return rows;
  });
}

export async function getAdminCustomerDetail(
  deps: Pick<RouterDeps, "prisma">,
  organizationId: string,
): Promise<AdminCustomerDetail> {
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS);
  return runAsSystem("read admin customer detail", async () => {
    const settings = await deps.prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { billingCurrency: true },
    });
    const currency = settings?.billingCurrency ?? "inr";
    const org = await deps.prisma.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        name: true,
        createdAt: true,
        suspendedReason: true,
        ...CUSTOMER_PLAN_SELECT,
        billing: true,
        members: {
          where: { role: { contains: "owner" } },
          take: 1,
          select: { user: { select: { id: true, name: true, email: true } } },
        },
        spaces: { select: { id: true } },
        paymentRecords: { orderBy: { createdAt: "desc" }, take: 25 },
      },
    });
    if (!org) throw new ORPCError("NOT_FOUND", { message: "Customer not found" });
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
    return {
      organizationId: org.id,
      organizationName: org.name,
      ownerUserId: owner?.id ?? null,
      ownerName: owner?.name ?? null,
      ownerEmail: owner?.email ?? null,
      ...customerPlan(await organizationPlan(deps.prisma, organizationId, now)),
      billingStatus: org.billing?.status ?? null,
      creditBalanceCents: Math.round(Number(org.modelCredits?.balanceMicros ?? 0n) / 10_000),
      totalSpent30dCents: Math.max(
        0,
        Math.round(Number(-(spent30d._sum.amountMicros ?? 0n)) / 10_000),
      ),
      totalPaidMinor: netPaidMinor(org.paymentRecords, currency),
      paymentCurrency: currency,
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
      tokenUsage: await hostedPlatformTokenUsage(deps.prisma, organizationId).then((usage) => ({
        grantedTokens: usage.grantedTokens,
        usedTokens: usage.usedTokens,
        remainingTokens: usage.remainingTokens,
        paidMinor: netPaidMinor(org.paymentRecords, currency),
        serviceCostUsd: usage.costUsd,
        currency: usage.currency,
        serviceCostMinor: {
          llm: Math.round(usage.costInCurrency.llm * 100),
          computer: Math.round(usage.costInCurrency.computer * 100),
          voice: Math.round(usage.costInCurrency.voice * 100),
          media: Math.round(usage.costInCurrency.media * 100),
          integrations: Math.round(usage.costInCurrency.integrations * 100),
        },
        platformFeeMinor: Math.round(usage.platformFeeInCurrency * 100),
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
  input: { organizationId: string; deltaCents?: number; deltaTokens?: number; reason: string },
): Promise<{ ok: true; newBalanceCents: number }> {
  let requestedMicros = BigInt(input.deltaCents ?? 0) * 10_000n;
  if (input.deltaTokens !== undefined) {
    const rate = await currentPlatformTokenRates(deps.prisma);
    requestedMicros = BigInt(Math.round(input.deltaTokens * rate.microsPerToken));
  }
  if (requestedMicros === 0n) {
    throw new ORPCError("BAD_REQUEST", { message: "Adjustment cannot be zero" });
  }
  const deltaCents = Number(
    requestedMicros > 0n
      ? requestedMicros / 10_000n
      : requestedMicros % 10_000n === 0n
        ? requestedMicros / 10_000n
        : requestedMicros / 10_000n - 1n,
  );
  input = { ...input, deltaCents };
  const account = await runAsSystem("adjust customer credits", async () => {
    const org = await deps.prisma.organization.findUnique({
      where: { id: input.organizationId },
      select: { id: true },
    });
    if (!org) throw new ORPCError("NOT_FOUND", { message: "Customer not found" });

    let appliedMicros = requestedMicros;
    if (requestedMicros > 0n) {
      const purchaseId = `admin_adj:${randomUUID()}`;
      const wholeCents = requestedMicros / 10_000n;
      const remainder = requestedMicros % 10_000n;
      if (wholeCents > 0n) {
        await reconcileCreditPurchase(deps.prisma, input.organizationId, {
          id: purchaseId,
          amountCents: Number(wholeCents),
        });
      } else {
        await creditAccount(deps.prisma, input.organizationId);
      }
      if (remainder > 0n) {
        await deps.prisma.$transaction(async (tx) => {
          const source = `purchase:${purchaseId}`;
          const existing = await tx.modelCreditEntry.findUnique({ where: { source } });
          if (existing) {
            await tx.modelCreditEntry.update({
              where: { id: existing.id },
              data: { amountMicros: { increment: remainder } },
            });
            await tx.modelCreditLot.updateMany({
              where: { id: existing.id },
              data: {
                amountMicros: { increment: remainder },
                availableMicros: { increment: remainder },
              },
            });
          } else {
            const entry = await tx.modelCreditEntry.create({
              data: {
                organizationId: input.organizationId,
                source,
                amountMicros: remainder,
              },
            });
            await tx.modelCreditLot.create({
              data: {
                id: entry.id,
                organizationId: input.organizationId,
                amountMicros: remainder,
                availableMicros: remainder,
              },
            });
          }
          await tx.modelCreditAccount.update({
            where: { organizationId: input.organizationId },
            data: { balanceMicros: { increment: remainder } },
          });
        });
      }
      await deps.prisma.modelCreditAccount.updateMany({
        where: { organizationId: input.organizationId, mode: null },
        data: { mode: "credits" },
      });
    } else {
      await creditAccount(deps.prisma, input.organizationId);
      appliedMicros = await deps.prisma.$transaction(async (tx) => {
        // Locked so concurrent debits cannot both spend the same balance.
        const [current] = await tx.$queryRaw<[{ balanceMicros: bigint }]>`
          SELECT "balanceMicros" FROM model_credit_accounts
          WHERE "organizationId" = ${input.organizationId} FOR UPDATE`;
        const debit = -appliedMicros;
        if (current.balanceMicros <= 0n)
          throw new ORPCError("BAD_REQUEST", { message: "This wallet has no credits to deduct" });
        if (current.balanceMicros < debit)
          throw new ORPCError("BAD_REQUEST", {
            message: "Deduction is more than the current balance",
          });
        await tx.modelCreditEntry.create({
          data: {
            organizationId: input.organizationId,
            source: `admin_debit:${randomUUID()}`,
            amountMicros: -debit,
          },
        });
        await tx.modelCreditAccount.update({
          where: { organizationId: input.organizationId },
          data: { balanceMicros: { decrement: debit } },
        });
        return -debit;
      });
    }

    // The credit entry's trigger journals the amount; repeating it here would make the reconciler
    // rebuild the wallet from a doubled total.
    await deps.prisma.billingAuditEvent.create({
      data: {
        source: `admin_credit_adj:${randomUUID()}`,
        kind: "admin_credit_adjustment",
        organizationId: input.organizationId,
        userId: actor.userId,
        details: {
          reason: input.reason,
          adminUserId: actor.userId,
          appliedMicros: appliedMicros.toString(),
        },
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
  deps: Pick<RouterDeps, "prisma" | "email" | "onEmailError"> & {
    realtime?: RealtimeFanout;
    env?: Pick<RouterDeps["env"], "webOrigin">;
  },
  actor: { userId: string; spaceId: string },
  input: AdminCustomerSetPlanInput,
): Promise<AdminCustomerDetail> {
  if (input.freeMonths === 0 && input.bonusCreditCents === 0)
    throw new ORPCError("BAD_REQUEST", { message: "Choose at least one month of access" });
  const { organizationId } = input;
  const tier = input.tier ?? "pro";
  await runAsSystem("assign complimentary customer plan", async () => {
    const [org, settings] = await Promise.all([
      deps.prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } }),
      deps.prisma.deploymentSettings.findUnique({
        where: { id: "default" },
        select: { saasMode: true },
      }),
    ]);
    if (!org) throw new ORPCError("NOT_FOUND", { message: "Customer not found" });

    // free_byok_tiers references model_credit_accounts(organizationId), so create it first.
    await creditAccount(deps.prisma, organizationId);
    if (input.freeMonths > 0)
      await deps.prisma.$transaction(async (tx) => {
        await extendByokFreePeriod(tx, organizationId, input.freeMonths * FREE_MONTH_DAYS, tier);
        // A complimentary tier only applies in own-key mode. An unfunded wallet loses nothing by
        // switching, and hosted-only deployments keep every wallet on credits.
        if (settings?.saasMode !== "hosted_only" && input.bonusCreditCents === 0)
          await tx.modelCreditAccount.updateMany({
            where: {
              organizationId,
              balanceMicros: { lte: 0n },
              OR: [{ mode: null }, { mode: "credits" }],
            },
            data: { mode: "byok" },
          });
        const grant = await tx.freeByokTier.findUniqueOrThrow({
          where: { organizationId_tier: { organizationId, tier } },
          select: { expiresAt: true },
        });
        await tx.billingAuditEvent.create({
          data: {
            source: `admin_plan_grant:${randomUUID()}`,
            kind: "admin_plan_grant",
            organizationId,
            userId: actor.userId,
            details: {
              tier,
              freeMonths: input.freeMonths,
              expiresAt: grant.expiresAt.toISOString(),
              adminUserId: actor.userId,
            },
          },
        });
      });
    if (input.bonusCreditCents > 0) {
      await reconcileCreditPurchase(deps.prisma, organizationId, {
        id: `admin_plan_bonus:${randomUUID()}`,
        amountCents: input.bonusCreditCents,
      });
      await deps.prisma.modelCreditAccount.updateMany({
        where: { organizationId, mode: null },
        data: { mode: "credits" },
      });
    }
  });
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: { action: "admin.customers.setPlan", ...input, tier },
  });
  // Unlock this week's tokens before members re-read billing, then tell the owner.
  const detail = await getAdminCustomerDetail(deps, organizationId);
  await publishOrganizationChange(deps.prisma, deps.realtime, organizationId);
  if (input.freeMonths > 0) await tellOwnerOfPlanGrant(deps, detail, tier);
  return detail;
}

async function tellOwnerOfPlanGrant(
  deps: Pick<RouterDeps, "prisma" | "email" | "onEmailError"> & {
    env?: Pick<RouterDeps["env"], "webOrigin">;
  },
  detail: AdminCustomerDetail,
  tier: ByokTier,
) {
  const webOrigin = deps.env?.webOrigin;
  if (
    !deps.email ||
    !webOrigin ||
    !detail.ownerEmail ||
    !detail.compExpiresAt ||
    detail.planTier !== tier
  )
    return;
  try {
    const owner = detail.ownerUserId
      ? await runAsSystem("read the customer language for a plan email", () =>
          deps.prisma.user.findUnique({
            where: { id: detail.ownerUserId ?? "" },
            select: { locale: true },
          }),
        )
      : null;
    await deps.email.send(
      await planGrantEmail(
        detail.ownerEmail,
        {
          plan: BYOK_TIERS[tier].name,
          endsAt: new Date(detail.compExpiresAt),
          url: new URL("/", webOrigin).href,
        },
        emailLocale(owner?.locale),
      ),
    );
  } catch (error) {
    deps.onEmailError?.(error);
  }
}

export async function setAdminCustomerSuspended(
  deps: Pick<RouterDeps, "prisma" | "events"> & { realtime?: RealtimeFanout },
  actor: { userId: string; spaceId: string },
  input: { organizationId: string; suspended: boolean; reason?: string },
): Promise<{ ok: true }> {
  const updated = await runAsSystem("update customer suspension status", () =>
    deps.prisma.organization.updateMany({
      where: { id: input.organizationId },
      data: {
        suspendedAt: input.suspended ? new Date() : null,
        suspendedReason: input.suspended ? (input.reason ?? "Suspended by admin") : null,
      },
    }),
  );
  if (updated.count === 0) throw new ORPCError("NOT_FOUND", { message: "Customer not found" });
  if (input.suspended) {
    await cancelSuspendedOrganizationRuns(deps.prisma, deps.events, input.organizationId);
  }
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

export async function deleteAdminCustomer(
  deps: Pick<RouterDeps, "prisma" | "billing" | "accountDeletion" | "env">,
  actor: { userId: string; spaceId: string },
  input: { organizationId: string; confirmEmail: string },
): Promise<{ ok: true }> {
  const owner = await runAsSystem("read the customer to delete", () =>
    deps.prisma.member.findFirst({
      where: { organizationId: input.organizationId, role: { contains: "owner" } },
      select: { user: { select: { id: true, email: true } } },
    }),
  );
  if (!owner) throw new ORPCError("NOT_FOUND", { message: "Customer not found" });
  if (owner.user.id === actor.userId)
    throw new ClientError("FORBIDDEN", "You cannot delete your own account here");
  if (await isAdmin(deps, owner.user.id))
    throw new ClientError("FORBIDDEN", "Admin accounts cannot be deleted here");
  if (input.confirmEmail.trim().toLowerCase() !== owner.user.email.toLowerCase())
    throw new ClientError("BAD_REQUEST", "Type the customer's email to confirm");
  if (!deps.accountDeletion) throw new Error("Account deletion is not configured");

  await deleteOperatorAccount(
    {
      prisma: deps.prisma,
      billing: deps.billing,
      ...deps.accountDeletion,
    },
    owner.user.id,
  );
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: {
      action: "admin.customers.delete",
      organizationId: input.organizationId,
    },
  });
  return { ok: true };
}
