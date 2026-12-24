import * as z from "zod";
import { Id } from "../ids.js";
import { PersonSchema } from "./person.js";

/** The organization's one owner, admins who manage its members with them, and everyone else. */
export const OrganizationRoleSchema = z.enum(["owner", "admin", "member"]);
export type OrganizationRole = z.infer<typeof OrganizationRoleSchema>;

export const OrganizationMemberSchema = PersonSchema.extend({
  role: OrganizationRoleSchema,
  /** Whether the viewer may remove them: never the owner or themselves. */
  manageable: z.boolean(),
  /** Whether the viewer may make them an admin or a member: not while their removal is unfinished. */
  roleChangeable: z.boolean(),
});
export type OrganizationMember = z.infer<typeof OrganizationMemberSchema>;

export const OrganizationInvitationSchema = z.object({
  id: Id,
  email: z.string(),
  /** The link to accept it, for sharing by hand when no email arrives. */
  url: z.string().url(),
  expiresAt: z.string(),
});
export type OrganizationInvitation = z.infer<typeof OrganizationInvitationSchema>;

export const OrganizationMembersSchema = z.object({
  members: z.array(OrganizationMemberSchema),
  /** Pending invitations; empty for someone who cannot manage members. */
  invitations: z.array(OrganizationInvitationSchema),
  /** True for the owner and admins: they invite, change roles and remove people. */
  canManage: z.boolean(),
  /** Email domains new members must be on; empty lets anyone in. */
  allowedDomains: z.array(z.string()),
});
export type OrganizationMembers = z.infer<typeof OrganizationMembersSchema>;

export const OrganizationInvitationPreviewSchema = z.object({
  organizationName: z.string(),
  inviterName: z.string(),
});
export type OrganizationInvitationPreview = z.infer<typeof OrganizationInvitationPreviewSchema>;

/** Workspace execution mode: single personal agent + shared computer, or multi-worker. */
export const WorkspaceModeSchema = z.enum(["single", "multi_worker"]);
export type WorkspaceMode = z.infer<typeof WorkspaceModeSchema>;

export const PlanCapabilitiesSchema = z.object({
  planTier: z.string().nullable(),
  singleBotOnly: z.boolean(),
  maxBots: z.number().int().min(1),
  canCreateOrganizations: z.boolean(),
});
export type PlanCapabilities = z.infer<typeof PlanCapabilitiesSchema>;

export const UNLIMITED_PLAN_BOTS = 10_000;

export function isOrgEligiblePlanTier(planTier: string | null | undefined): boolean {
  const tier = planTier?.trim().toLowerCase() ?? "";
  return (
    tier === "pro" || tier === "max" || tier === "agency" || tier === "org" || tier === "ultra"
  );
}

/**
 * Resolves single-bot vs Pro/Max multi-bot & organization entitlements.
 * Only Hosted SaaS mode locks Base/unpaid accounts to a single bot and disables org creation.
 */
export function resolvePlanCapabilities(input: {
  planTier?: string | null;
  planStatus?: string | null;
  saasMode?: "byok" | "hosted_only" | null;
  billingEnabled?: boolean;
  isAdmin?: boolean;
}): PlanCapabilities {
  if (input.isAdmin || !input.billingEnabled || input.saasMode !== "hosted_only") {
    return {
      planTier: input.planTier ?? "max",
      singleBotOnly: false,
      maxBots: UNLIMITED_PLAN_BOTS,
      canCreateOrganizations: true,
    };
  }
  const active =
    input.planStatus === "paid" ||
    input.planStatus === "trialing" ||
    input.planStatus === "complimentary";
  const tier = input.planTier?.trim().toLowerCase() ?? null;
  if (active && isOrgEligiblePlanTier(tier)) {
    return {
      planTier: tier,
      singleBotOnly: false,
      maxBots: UNLIMITED_PLAN_BOTS,
      canCreateOrganizations: true,
    };
  }
  return {
    planTier: active ? (tier ?? "base") : null,
    singleBotOnly: true,
    maxBots: 1,
    canCreateOrganizations: false,
  };
}

export const MIN_MULTI_WORKER_CREDITS_CENTS = 500;
export const ADMIN_MAX_WORKERS = 20;

export function planMaxWorkersForTier(planTier: string | null | undefined, seats = 1): number {
  const normalized = planTier?.trim().toLowerCase() ?? "";
  if (normalized === "agency" || normalized === "max") return 10;
  if (normalized === "org" || normalized === "pro" || normalized === "credits") return 5;
  if (seats > 1) return 5;
  return 1;
}

export function isMultiWorkerEntitledTier(input: {
  planTier?: string | null;
  planStatus?: string | null;
  seats?: number | null;
  isAdmin?: boolean;
}): boolean {
  if (input.isAdmin) return true;
  const active =
    input.planStatus === "paid" ||
    input.planStatus === "trialing" ||
    input.planStatus === "complimentary";
  if (!active) return false;
  return planMaxWorkersForTier(input.planTier, input.seats ?? 1) >= 2;
}

export const UpdateWorkspaceModeInputSchema = z.object({
  organizationId: Id.optional(),
  workspaceMode: WorkspaceModeSchema,
  maxWorkers: z.number().int().optional(),
  confirmed: z.boolean().optional(),
});
export type UpdateWorkspaceModeInput = z.infer<typeof UpdateWorkspaceModeInputSchema>;

export const WorkspaceModeErrorCodeSchema = z.enum([
  "CONFIRMATION_REQUIRED",
  "PLAN_ENTITLEMENT_REQUIRED",
  "INSUFFICIENT_CREDITS",
  "INVALID_MAX_WORKERS",
  "FORBIDDEN",
]);
export type WorkspaceModeErrorCode = z.infer<typeof WorkspaceModeErrorCodeSchema>;

export type WorkspaceModeValidationResult =
  | { ok: true; maxWorkers: number }
  | {
      ok: false;
      status: 400 | 402 | 403;
      code: WorkspaceModeErrorCode;
      field: "plan" | "walletBalance" | "maxWorkers" | "confirmed";
      error: string;
    };

/** Shared validation for enabling Multi-Worker on both settings UI and PUT /api/workspace/mode. */
export function validateMultiWorkerActivation(input: {
  multiWorkerEligible: boolean;
  planMaxWorkers: number;
  walletBalanceCents: number;
  minRequiredCreditsCents: number;
  maxWorkers: number;
  skipCreditCheck?: boolean;
}): WorkspaceModeValidationResult {
  if (!input.multiWorkerEligible) {
    return {
      ok: false,
      status: 403,
      code: "PLAN_ENTITLEMENT_REQUIRED",
      field: "plan",
      error: "Active Pro, Org, or Agency plan required to enable Multi-Worker mode.",
    };
  }
  if (!input.skipCreditCheck && input.walletBalanceCents < input.minRequiredCreditsCents) {
    return {
      ok: false,
      status: 402,
      code: "INSUFFICIENT_CREDITS",
      field: "walletBalance",
      error: "Insufficient wallet balance to enable Multi-Worker mode.",
    };
  }
  if (
    !Number.isInteger(input.maxWorkers) ||
    input.maxWorkers < 2 ||
    input.maxWorkers > input.planMaxWorkers
  ) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_MAX_WORKERS",
      field: "maxWorkers",
      error: `Worker limit must be between 2 and ${input.planMaxWorkers}.`,
    };
  }
  return { ok: true, maxWorkers: input.maxWorkers };
}

export const WorkspaceModeStateSchema = z.object({
  organizationId: Id,
  workspaceMode: WorkspaceModeSchema,
  maxWorkers: z.number().int().min(1),
  multiWorkerEligible: z.boolean(),
  planMaxWorkers: z.number().int().min(1),
  walletBalanceCents: z.number().int().nonnegative(),
  minRequiredCreditsCents: z.number().int().nonnegative(),
});
export type WorkspaceModeState = z.infer<typeof WorkspaceModeStateSchema>;

/** Every organization the signed-in user belongs to, and which one the current Space belongs to. */
export const OrganizationListSchema = z.object({
  activeOrganizationId: Id,
  organizations: z.array(
    z.object({
      id: Id,
      name: z.string(),
      /** Where the user lands in it: its default Space if they belong to it, else their own. */
      defaultSpaceId: Id,
      spaceIds: z.array(Id),
      /** Whether the user owns it, so can rename or delete it. */
      canManage: z.boolean(),
      role: OrganizationRoleSchema,
      /** Everyone in it but guests, the user included. */
      memberCount: z.number().int().positive(),
      /** A chat in it is unread for the user and not snoozed. Missing from an older server. */
      hasUnread: z.boolean().optional(),
      workspaceMode: WorkspaceModeSchema.optional(),
      maxWorkers: z.number().int().min(1).optional(),
      multiWorkerEligible: z.boolean().optional(),
      planMaxWorkers: z.number().int().min(1).optional(),
      walletBalanceCents: z.number().int().nonnegative().optional(),
      minRequiredCreditsCents: z.number().int().nonnegative().optional(),
    }),
  ),
});
export type OrganizationList = z.infer<typeof OrganizationListSchema>;
