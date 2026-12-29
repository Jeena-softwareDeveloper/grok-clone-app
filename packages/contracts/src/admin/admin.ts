import * as z from "zod";
import { ByokTierSchema, SaasPlanKindSchema, SaasPlanSummarySchema } from "../billing/billing.js";
import { AdminCustomerTokenUsageSchema } from "../billing/platform-tokens.js";
import { ComputerSizeSchema } from "../computers/computer.js";
import { Id } from "../ids.js";

export const CredentialCategorySchema = z.enum([
  "ai_model",
  "billing",
  "sandbox",
  "email",
  "media",
  "voice",
  "search",
]);
export type CredentialCategory = z.infer<typeof CredentialCategorySchema>;

export const AdminDashboardSummarySchema = z.object({
  totalUsers: z.number().int().nonnegative(),
  newUsersLast7d: z.number().int().nonnegative(),
  paidCustomers: z.number().int().nonnegative(),
  trialingCustomers: z.number().int().nonnegative(),
  complimentaryCustomers: z.number().int().nonnegative(),
  freeUsers: z.number().int().nonnegative(),
  pastDueCustomers: z.number().int().nonnegative(),
  suspendedOrganizations: z.number().int().nonnegative(),
  currency: z.string(),
  totalRevenueMinor: z.number().int().nonnegative(),
  revenueLast30dMinor: z.number().int().nonnegative(),
  refundedLast30dMinor: z.number().int().nonnegative(),
  outstandingCreditCents: z.number().int().nonnegative(),
  aiSpendLast30dCents: z.number().int().nonnegative(),
  runsLast24h: z.number().int().nonnegative(),
  failedRunsLast24h: z.number().int().nonnegative(),
  activeAiCredentials: z.number().int().nonnegative(),
  activeBillingProvider: z.string().nullable(),
  saasMode: z.enum(["byok", "hosted_only"]),
  freeTierEnabled: z.boolean(),
  recentCustomers: z.array(
    z.object({
      organizationId: Id,
      name: z.string(),
      ownerEmail: z.string(),
      planLabel: z.string(),
      status: z.string(),
      creditBalanceCents: z.number().int(),
      createdAt: z.string(),
    }),
  ),
  recentPayments: z.array(
    z.object({
      id: z.string(),
      customerEmail: z.string().nullable(),
      amountMinor: z.number().int().nonnegative(),
      currency: z.string(),
      status: z.string(),
      createdAt: z.string(),
    }),
  ),
});
export type AdminDashboardSummary = z.infer<typeof AdminDashboardSummarySchema>;

const AdminCustomerPlanStatusSchema = z.enum([
  "paid",
  "trialing",
  "complimentary",
  "past_due",
  "canceled",
  "free",
  "suspended",
]);
export type AdminCustomerPlanStatus = z.infer<typeof AdminCustomerPlanStatusSchema>;

export const AdminCustomerFilterSchema = z.enum([
  "all",
  "paid",
  "trialing",
  "complimentary",
  "free",
  "past_due",
  "suspended",
]);
export type AdminCustomerFilter = z.infer<typeof AdminCustomerFilterSchema>;

export const AdminCustomerRowSchema = z.object({
  organizationId: Id,
  organizationName: z.string(),
  ownerUserId: Id.nullable(),
  ownerName: z.string().nullable(),
  ownerEmail: z.string().nullable(),
  planStatus: AdminCustomerPlanStatusSchema,
  /** The tier the plan grants, or "credits" for a monthly credit plan; null without a plan. */
  planTier: z.string().nullable(),
  /** When the latest complimentary grant ends, while it runs. */
  compExpiresAt: z.string().nullable(),
  billingStatus: z.string().nullable(),
  creditBalanceCents: z.number().int(),
  totalSpent30dCents: z.number().int().nonnegative(),
  totalPaidMinor: z.number().int().nonnegative(),
  paymentCurrency: z.string(),
  runsLast30d: z.number().int().nonnegative(),
  suspendedAt: z.string().nullable(),
  suspendedReason: z.string().nullable(),
  createdAt: z.string(),
  /** Platform tokens still available to the customer. */
  remainingTokens: z.number().optional(),
  /** Platform tokens the customer has used. */
  usedTokens: z.number().optional(),
  /** Platform tokens granted to the customer. */
  grantedTokens: z.number().optional(),
  /** When the current plan, trial or complimentary access ends. */
  planEndsAt: z.string().nullable().optional(),
});
export type AdminCustomerRow = z.infer<typeof AdminCustomerRowSchema>;

export const AdminCustomerDetailSchema = AdminCustomerRowSchema.extend({
  customerId: z.string().nullable(),
  trialEndsAt: z.string().nullable(),
  currentPeriodEndsAt: z.string().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  botsCount: z.number().int().nonnegative(),
  payments: z.array(
    z.object({
      id: z.string(),
      provider: z.string(),
      providerPaymentId: z.string(),
      amountMinor: z.number().int().nonnegative(),
      refundedMinor: z.number().int().nonnegative(),
      currency: z.string(),
      status: z.string(),
      kind: z.string(),
      createdAt: z.string(),
    }),
  ),
  tokenUsage: AdminCustomerTokenUsageSchema.optional(),
  recentCreditEntries: z.array(
    z.object({
      id: z.string(),
      source: z.string(),
      amountCents: z.number().int(),
      provider: z.string().nullable(),
      model: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
export type AdminCustomerDetail = z.infer<typeof AdminCustomerDetailSchema>;

export const AdminPlanUpsertSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).nullable().optional(),
  kind: SaasPlanKindSchema.default("subscription"),
  currency: z.string().trim().min(3).max(8).default("inr"),
  monthlyPriceMinor: z.number().int().nonnegative().nullable().optional(),
  annualPriceMinor: z.number().int().nonnegative().nullable().optional(),
  includedCreditCents: z.number().int().nonnegative().max(10_000_000).default(0),
  includedPlatformTokens: z.number().int().nonnegative().max(10_000_000_000).optional(),
  computerAllowanceCents: z.number().int().nonnegative().max(10_000_000).default(0),
  computerSize: ComputerSizeSchema.default("standard"),
  providerPlanMonthlyId: z.string().trim().max(120).nullable().optional(),
  providerPlanAnnualId: z.string().trim().max(120).nullable().optional(),
  features: z.array(z.string().trim().min(1).max(160)).max(12).default([]),
  sortOrder: z.number().int().min(0).max(999).default(0),
  active: z.boolean().default(true),
  isDefaultStarter: z.boolean().default(false),
});
export type AdminPlanUpsert = z.infer<typeof AdminPlanUpsertSchema>;

export const AdminPlanSchema = SaasPlanSummarySchema;
export type AdminPlan = z.infer<typeof AdminPlanSchema>;

export const AdminPaymentRowSchema = z.object({
  id: z.string(),
  provider: z.string(),
  providerPaymentId: z.string(),
  providerOrderId: z.string().nullable(),
  providerInvoiceId: z.string().nullable(),
  organizationId: Id.nullable(),
  customerEmail: z.string().nullable(),
  customerName: z.string().nullable(),
  planId: z.string().nullable(),
  kind: z.string(),
  amountMinor: z.number().int().nonnegative(),
  refundedMinor: z.number().int().nonnegative(),
  currency: z.string(),
  status: z.string(),
  refundId: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminPaymentRow = z.infer<typeof AdminPaymentRowSchema>;

export const AdminRefundPreviewSchema = z.object({
  paymentId: z.string(),
  provider: z.string(),
  providerPaymentId: z.string(),
  currency: z.string(),
  amountMinor: z.number().int().nonnegative(),
  alreadyRefundedMinor: z.number().int().nonnegative(),
  refundableMinor: z.number().int().nonnegative(),
  currentCreditBalanceCents: z.number().int(),
  estimatedCreditClawbackCents: z.number().int().nonnegative(),
  estimatedTokensRemoved: z.number().int().nonnegative(),
});
export type AdminRefundPreview = z.infer<typeof AdminRefundPreviewSchema>;

export const AdminCredentialSummarySchema = z.object({
  id: z.string(),
  category: CredentialCategorySchema,
  provider: z.string(),
  label: z.string(),
  keyHint: z.string().nullable(),
  enabled: z.boolean(),
  isDefault: z.boolean(),
  allowedModels: z.array(z.string()),
  priority: z.number().int(),
  lastVerifiedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  updatedAt: z.string(),
});
export type AdminCredentialSummary = z.infer<typeof AdminCredentialSummarySchema>;

export const AdminCredentialUpsertSchema = z.object({
  id: z.string().optional(),
  category: CredentialCategorySchema,
  provider: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(100),
  /** Plaintext key/JSON secret payload when creating or rotating; omit when editing metadata only. */
  secretValue: z.string().min(1).max(8000).optional(),
  /** Extra non-secret identifier or JSON fields (e.g. billing public key id / webhook secret). */
  secondarySecret: z.string().max(4000).optional(),
  webhookSecret: z.string().max(4000).optional(),
  enabled: z.boolean().default(true),
  isDefault: z.boolean().default(false),
  allowedModels: z.array(z.string().trim().min(1).max(160)).max(60).default([]),
  /** Optional model ID to activate on `DeploymentSettings` when saving this key as default. */
  defaultModelId: z.string().trim().min(1).max(160).nullable().optional(),
  priority: z.number().int().min(0).max(999).default(0),
});
export type AdminCredentialUpsert = z.infer<typeof AdminCredentialUpsertSchema>;

export const AdminEnvCredentialStatusSchema = z.object({
  category: CredentialCategorySchema,
  provider: z.string(),
  label: z.string(),
  envConfigured: z.boolean(),
  vaultConfigured: z.boolean(),
  /** Which key the app uses for this provider: the vault key when enabled, else the env key. */
  activeSource: z.enum(["vault", "env", "none"]),
  supportsTest: z.boolean(),
  availableModels: z.array(z.object({ id: z.string(), label: z.string() })).optional(),
});
export type AdminEnvCredentialStatus = z.infer<typeof AdminEnvCredentialStatusSchema>;

export const AdminConfigSchema = z.object({
  saasMode: z.enum(["byok", "hosted_only"]),
  freeTierEnabled: z.boolean(),
  starterCreditCents: z.number().int().nonnegative(),
  starterRefreshMonthly: z.boolean(),
  billingProvider: z.string().nullable(),
  billingCurrency: z.string(),
  defaultModelProvider: z.string().nullable(),
  defaultModelId: z.string().nullable(),
  availableBillingProviders: z.array(
    z.object({ id: z.string(), label: z.string(), active: z.boolean() }),
  ),
  signupEnabled: z.boolean(),
});
export type AdminConfig = z.infer<typeof AdminConfigSchema>;

export const AdminConfigUpdateSchema = z.object({
  saasMode: z.enum(["byok", "hosted_only"]).optional(),
  freeTierEnabled: z.boolean().optional(),
  starterCreditCents: z.number().int().nonnegative().max(10_000_000).optional(),
  starterRefreshMonthly: z.boolean().optional(),
  billingProvider: z.string().trim().min(1).max(64).nullable().optional(),
  billingCurrency: z.string().trim().min(3).max(8).optional(),
  defaultModelProvider: z.string().trim().min(1).max(64).nullable().optional(),
  defaultModelId: z.string().trim().min(1).max(160).nullable().optional(),
});
export type AdminConfigUpdate = z.infer<typeof AdminConfigUpdateSchema>;

export const AdminCustomerSetPlanInputSchema = z.object({
  organizationId: Id,
  tier: ByokTierSchema.optional(),
  freeMonths: z.number().int().min(0).max(120).default(1),
  bonusCreditCents: z.number().int().min(0).max(10_000_000).default(0),
});
export type AdminCustomerSetPlanInput = z.infer<typeof AdminCustomerSetPlanInputSchema>;

export const AdminUsageRangeSchema = z.enum(["today", "7d", "30d", "all"]);
export type AdminUsageRange = z.infer<typeof AdminUsageRangeSchema>;

export const AdminUsageRowSchema = z.object({
  credentialId: z.string().nullable(),
  category: CredentialCategorySchema,
  provider: z.string(),
  label: z.string(),
  keyHint: z.string().nullable(),
  enabled: z.boolean(),
  unassigned: z.boolean(),
  modelCalls: z.number().int().nonnegative(),
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  totalTokens: z.number().nonnegative(),
  computerSeconds: z.number().nonnegative(),
  speechUnits: z.number().nonnegative(),
  mediaGenerations: z.number().int().nonnegative(),
  platformTokens: z.number().nonnegative(),
});
export type AdminUsageRow = z.infer<typeof AdminUsageRowSchema>;

export const AdminUsageSummarySchema = z.object({
  range: AdminUsageRangeSchema,
  modelTokens: z.number().nonnegative(),
  computerSeconds: z.number().nonnegative(),
  platformTokens: z.number().nonnegative(),
  rows: z.array(AdminUsageRowSchema),
});
export type AdminUsageSummary = z.infer<typeof AdminUsageSummarySchema>;
