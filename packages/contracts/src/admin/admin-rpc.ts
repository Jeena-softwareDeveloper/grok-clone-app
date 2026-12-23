import { oc } from "@orpc/contract";
import * as z from "zod";
import {
  AdminRevenueSplitSchema,
  AdminTokenRatesViewSchema,
  PlatformTokenRatesSchema,
} from "../billing/platform-tokens.js";
import { Id } from "../ids.js";
import {
  AdminConfigSchema,
  AdminConfigUpdateSchema,
  AdminCredentialSummarySchema,
  AdminCredentialUpsertSchema,
  AdminCustomerDetailSchema,
  AdminCustomerFilterSchema,
  AdminCustomerRowSchema,
  AdminCustomerSetPlanInputSchema,
  AdminDashboardSummarySchema,
  AdminEnvCredentialStatusSchema,
  AdminPaymentRowSchema,
  AdminPlanSchema,
  AdminPlanUpsertSchema,
  AdminRefundPreviewSchema,
  AdminUsageRangeSchema,
  AdminUsageSummarySchema,
} from "./admin.js";

export const adminRpc = {
  admin: {
    dashboard: {
      summary: oc.output(AdminDashboardSummarySchema),
    },
    customers: {
      list: oc
        .input(
          z
            .object({
              filter: AdminCustomerFilterSchema.optional(),
              search: z.string().trim().max(120).optional(),
              limit: z.number().int().min(1).max(200).optional(),
            })
            .optional(),
        )
        .output(z.array(AdminCustomerRowSchema)),
      get: oc.input(z.object({ organizationId: Id })).output(AdminCustomerDetailSchema),
      adjustCredits: oc
        .input(
          z.object({
            organizationId: Id,
            deltaCents: z.number().int().min(-10_000_000).max(10_000_000).optional(),
            /** Platform tokens to add, or to deduct when negative. */
            deltaTokens: z.number().min(-10_000_000_000).max(10_000_000_000).optional(),
            reason: z.string().trim().min(1).max(200),
          }),
        )
        .output(z.object({ ok: z.literal(true), newBalanceCents: z.number().int() })),
      setPlan: oc.input(AdminCustomerSetPlanInputSchema).output(AdminCustomerDetailSchema),
      setSuspended: oc
        .input(
          z.object({
            organizationId: Id,
            suspended: z.boolean(),
            reason: z.string().trim().max(240).optional(),
          }),
        )
        .output(z.object({ ok: z.literal(true) })),
      syncBilling: oc
        .input(z.object({ organizationId: Id }))
        .output(z.object({ ok: z.literal(true), synced: z.boolean() })),
      delete: oc
        .input(
          z.object({
            organizationId: Id,
            confirmEmail: z.string().trim().min(3).max(320),
          }),
        )
        .output(z.object({ ok: z.literal(true) })),
    },
    plans: {
      list: oc.output(z.array(AdminPlanSchema)),
      upsert: oc.input(AdminPlanUpsertSchema).output(AdminPlanSchema),
      archive: oc
        .input(z.object({ id: z.string().min(1).max(64) }))
        .output(z.object({ ok: z.literal(true) })),
      setActive: oc
        .input(z.object({ id: z.string().min(1).max(64), active: z.boolean() }))
        .output(AdminPlanSchema),
    },
    payments: {
      list: oc
        .input(
          z
            .object({
              status: z.string().trim().max(40).optional(),
              search: z.string().trim().max(120).optional(),
              limit: z.number().int().min(1).max(200).optional(),
            })
            .optional(),
        )
        .output(z.array(AdminPaymentRowSchema)),
    },
    refunds: {
      preview: oc
        .input(z.object({ paymentId: z.string().min(1) }))
        .output(AdminRefundPreviewSchema),
      execute: oc
        .input(
          z.object({
            paymentId: z.string().min(1),
            amountMinor: z.number().int().positive().optional(),
            reason: z.string().trim().max(240).optional(),
            clawbackCredits: z.boolean().default(true),
          }),
        )
        .output(
          z.object({
            ok: z.literal(true),
            refundId: z.string(),
            refundedMinor: z.number().int().nonnegative(),
            status: z.string(),
          }),
        ),
    },
    credentials: {
      list: oc.output(
        z.object({
          saved: z.array(AdminCredentialSummarySchema),
          providers: z.array(AdminEnvCredentialStatusSchema),
          defaultModelProvider: z.string().nullable(),
          defaultModelId: z.string().nullable(),
        }),
      ),
      upsert: oc.input(AdminCredentialUpsertSchema).output(AdminCredentialSummarySchema),
      delete: oc
        .input(z.object({ id: z.string().min(1) }))
        .output(z.object({ ok: z.literal(true) })),
      test: oc
        .input(z.object({ id: z.string().min(1) }))
        .output(z.object({ ok: z.boolean(), message: z.string() })),
    },
    config: {
      get: oc.output(AdminConfigSchema),
      update: oc.input(AdminConfigUpdateSchema).output(AdminConfigSchema),
    },
    tokenRates: {
      get: oc.output(AdminTokenRatesViewSchema),
      update: oc.input(PlatformTokenRatesSchema).output(AdminTokenRatesViewSchema),
    },
    revenue: {
      split: oc
        .input(z.object({ days: z.number().int().min(1).max(366).optional() }).optional())
        .output(AdminRevenueSplitSchema),
    },
    usage: {
      summary: oc
        .input(z.object({ range: AdminUsageRangeSchema.default("30d") }).optional())
        .output(AdminUsageSummarySchema),
    },
  },
};
