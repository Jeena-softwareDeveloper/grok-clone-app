import { runAsSystem } from "@rakazo/db";
import { getAdminConfig, updateAdminConfig } from "../admin/config.js";
import {
  deleteAdminCredential,
  listAdminCredentials,
  testAdminCredential,
  upsertAdminCredential,
} from "../admin/credentials.js";
import {
  adjustAdminCustomerCredits,
  deleteAdminCustomer,
  getAdminCustomerDetail,
  listAdminCustomers,
  setAdminCustomerPlan,
  setAdminCustomerSuspended,
} from "../admin/customers.js";
import { getAdminDashboardSummary } from "../admin/dashboard.js";
import {
  archiveAdminPlan,
  listAdminPlans,
  setAdminPlanActive,
  upsertAdminPlan,
} from "../admin/plans.js";
import { executeAdminRefund, listAdminPayments, previewAdminRefund } from "../admin/refunds.js";
import {
  getAdminRevenueSplit,
  getAdminTokenRates,
  updateAdminTokenRates,
} from "../admin/token-rates.js";
import { getAdminUsageSummary } from "../admin/usage.js";
import { requireAdmin } from "../auth/admins.js";
import type { RouterContext } from "./context.js";

export function adminRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;

  return {
    admin: {
      dashboard: {
        summary: authed.admin.dashboard.summary.handler(async ({ context }) => {
          await requireAdmin(deps, context.actor.userId);
          return getAdminDashboardSummary(deps);
        }),
      },
      customers: {
        list: authed.admin.customers.list.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return listAdminCustomers(deps, input);
        }),
        get: authed.admin.customers.get.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return getAdminCustomerDetail(deps, input.organizationId);
        }),
        adjustCredits: authed.admin.customers.adjustCredits.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return adjustAdminCustomerCredits(deps, context.actor, input);
        }),
        setPlan: authed.admin.customers.setPlan.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return setAdminCustomerPlan(deps, context.actor, input);
        }),
        setSuspended: authed.admin.customers.setSuspended.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return setAdminCustomerSuspended(deps, context.actor, input);
        }),
        delete: authed.admin.customers.delete.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return deleteAdminCustomer(deps, context.actor, input);
        }),
        syncBilling: authed.admin.customers.syncBilling.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          const account = await runAsSystem("read customer billing for sync", () =>
            deps.prisma.billingAccount.findUnique({
              where: { organizationId: input.organizationId },
              select: { customerId: true },
            }),
          );
          // Sync only rewrites the subscription snapshot; complimentary grants live on the wallet.
          if (!account || !deps.billing) return { ok: true as const, synced: false };
          await deps.billing.sync(account.customerId);
          return { ok: true as const, synced: true };
        }),
      },
      plans: {
        list: authed.admin.plans.list.handler(async ({ context }) => {
          await requireAdmin(deps, context.actor.userId);
          return listAdminPlans(deps.prisma);
        }),
        upsert: authed.admin.plans.upsert.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return upsertAdminPlan(deps.prisma, context.actor, input);
        }),
        archive: authed.admin.plans.archive.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return archiveAdminPlan(deps.prisma, context.actor, input.id);
        }),
        setActive: authed.admin.plans.setActive.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return setAdminPlanActive(deps.prisma, context.actor, input);
        }),
      },
      payments: {
        list: authed.admin.payments.list.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return listAdminPayments(deps, input);
        }),
      },
      refunds: {
        preview: authed.admin.refunds.preview.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return previewAdminRefund(deps, input.paymentId);
        }),
        execute: authed.admin.refunds.execute.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return executeAdminRefund(deps, context.actor, input);
        }),
      },
      credentials: {
        list: authed.admin.credentials.list.handler(async ({ context }) => {
          await requireAdmin(deps, context.actor.userId);
          return listAdminCredentials(deps);
        }),
        upsert: authed.admin.credentials.upsert.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return upsertAdminCredential(deps, context.actor, input, context.signal);
        }),
        delete: authed.admin.credentials.delete.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return deleteAdminCredential(deps, context.actor, input.id);
        }),
        test: authed.admin.credentials.test.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return testAdminCredential(deps, input.id, context.signal);
        }),
      },
      tokenRates: {
        get: authed.admin.tokenRates.get.handler(async ({ context }) => {
          await requireAdmin(deps, context.actor.userId);
          return getAdminTokenRates(deps.prisma);
        }),
        update: authed.admin.tokenRates.update.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return updateAdminTokenRates(deps.prisma, context.actor, input);
        }),
      },
      revenue: {
        split: authed.admin.revenue.split.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return getAdminRevenueSplit(deps.prisma, input?.days ?? 30);
        }),
      },
      usage: {
        summary: authed.admin.usage.summary.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return getAdminUsageSummary(deps, input?.range ?? "30d");
        }),
      },
      config: {
        get: authed.admin.config.get.handler(async ({ context }) => {
          await requireAdmin(deps, context.actor.userId);
          return getAdminConfig(deps);
        }),
        update: authed.admin.config.update.handler(async ({ context, input }) => {
          await requireAdmin(deps, context.actor.userId);
          return updateAdminConfig(deps, context.actor, input);
        }),
      },
    },
  };
}
