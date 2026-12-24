import { ORPCError } from "@orpc/server";
import type {
  Actor,
  PlanCapabilities,
  WorkspaceMode,
  WorkspaceModeErrorCode,
  WorkspaceModeState,
} from "@rakazo/contracts";
import {
  ADMIN_MAX_WORKERS,
  isMultiWorkerEntitledTier,
  MIN_MULTI_WORKER_CREDITS_CENTS,
  planMaxWorkersForTier,
  resolvePlanCapabilities,
  validateMultiWorkerActivation,
  WorkspaceModeSchema,
} from "@rakazo/contracts";
import {
  homeOrganizationId,
  LIVE_ORGANIZATION,
  latestHostedPlanPayment,
  organizationForMember,
  organizationRole,
  recordAuditEvent,
  runAsSystem,
  unexpiredCreditAccount,
} from "@rakazo/db";
import { customerPlan } from "../admin/customers.js";
import { isAdmin } from "../auth/admins.js";
import { isBillingConfigured } from "../billing/billing.js";
import type { RouterDeps } from "../router.js";

export class WorkspaceModeError extends Error {
  constructor(
    readonly status: 400 | 402 | 403 | 404,
    readonly code: WorkspaceModeErrorCode | "NOT_FOUND",
    message: string,
    readonly field?: "plan" | "walletBalance" | "maxWorkers" | "confirmed",
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "WorkspaceModeError";
  }
}

type WorkspaceModeDeps = Pick<RouterDeps, "prisma" | "events"> & {
  env: Pick<RouterDeps["env"], "adminEmails">;
};

const WORKSPACE_MODE_ORG_SELECT = {
  id: true,
  name: true,
  workspaceMode: true,
  maxWorkers: true,
  suspendedAt: true,
  billing: {
    select: {
      status: true,
      byokTier: true,
      creditAmountCents: true,
      seats: true,
    },
  },
  modelCredits: {
    select: {
      balanceMicros: true,
      byokFreeUntil: true,
      freeByokTiers: { select: { tier: true, expiresAt: true } },
    },
  },
} as const;

export function parseWorkspaceMode(value: string | null | undefined): WorkspaceMode {
  const parsed = WorkspaceModeSchema.safeParse(value);
  return parsed.success ? parsed.data : "single";
}

async function effectiveOrgPlan(
  prisma: WorkspaceModeDeps["prisma"],
  org: Parameters<typeof customerPlan>[0] & { id: string },
): Promise<{ planStatus: string; planTier: string | null }> {
  const base = customerPlan(org);
  const records = (prisma as Partial<WorkspaceModeDeps["prisma"]>).billingPaymentRecord;
  if (records && typeof records.findMany === "function") {
    const latestHosted = await latestHostedPlanPayment(prisma, org.id).catch(() => null);
    if (latestHosted?.period.plan.id) {
      return {
        planStatus: org.suspendedAt ? "suspended" : "paid",
        planTier: latestHosted.period.plan.id,
      };
    }
  }
  return { planStatus: base.planStatus, planTier: base.planTier };
}

async function computeOrganizationWorkspaceState(
  deps: Pick<WorkspaceModeDeps, "prisma">,
  admin: boolean,
  orgId: string,
): Promise<{ state: WorkspaceModeState; name: string; suspendedAt: Date | null } | null> {
  if (!("organization" in deps.prisma) || !deps.prisma.organization?.findFirst) return null;
  const org = await deps.prisma.organization.findFirst({
    where: { id: orgId, ...LIVE_ORGANIZATION },
    select: WORKSPACE_MODE_ORG_SELECT,
  });
  if (!org) return null;

  const creditAccount = await unexpiredCreditAccount(deps.prisma, org.id).catch(() => null);
  const balanceMicros = creditAccount?.balanceMicros ?? org.modelCredits?.balanceMicros ?? 0n;
  const walletBalanceCents = Math.max(0, Math.floor(Number(balanceMicros) / 10_000));
  const { planStatus, planTier } = await effectiveOrgPlan(deps.prisma, org);
  const seats = org.billing?.seats ?? 1;
  const multiWorkerEligible = isMultiWorkerEntitledTier({
    planTier,
    planStatus,
    seats,
    isAdmin: admin,
  });
  const planMaxWorkers = admin
    ? ADMIN_MAX_WORKERS
    : Math.max(1, planMaxWorkersForTier(planTier, seats));
  const workspaceMode = parseWorkspaceMode(org.workspaceMode);

  return {
    name: org.name,
    suspendedAt: org.suspendedAt,
    state: {
      organizationId: org.id,
      workspaceMode,
      maxWorkers: workspaceMode === "multi_worker" ? Math.max(2, org.maxWorkers) : 1,
      multiWorkerEligible,
      planMaxWorkers,
      walletBalanceCents,
      minRequiredCreditsCents: MIN_MULTI_WORKER_CREDITS_CENTS,
    },
  };
}

/** Batch-computes workspace mode & eligibility fields for `organizations.list`. */
export async function enrichOrganizationsWorkspaceState<
  T extends { id: string; workspaceMode?: WorkspaceMode; maxWorkers?: number },
>(
  deps: WorkspaceModeDeps,
  userId: string,
  organizations: readonly T[],
): Promise<Array<T & Omit<WorkspaceModeState, "organizationId">>> {
  if (organizations.length === 0) return [];
  const admin = await isAdmin(deps, userId);
  const resolved = await Promise.all(
    organizations.map(async (org) => {
      const info = await computeOrganizationWorkspaceState(deps, admin, org.id);
      if (!info) {
        return {
          ...org,
          workspaceMode: org.workspaceMode ?? ("single" as const),
          maxWorkers: org.maxWorkers ?? 1,
          multiWorkerEligible: admin,
          planMaxWorkers: admin ? ADMIN_MAX_WORKERS : 1,
          walletBalanceCents: 0,
          minRequiredCreditsCents: MIN_MULTI_WORKER_CREDITS_CENTS,
        };
      }
      const { organizationId: _ignored, ...fields } = info.state;
      return { ...org, ...fields };
    }),
  );
  return resolved;
}

export async function getWorkspaceModeState(
  deps: WorkspaceModeDeps,
  actor: Pick<Actor, "userId" | "spaceId">,
  organizationId?: string,
): Promise<WorkspaceModeState> {
  return runAsSystem("read organization workspace mode", async () => {
    const targetOrgId = organizationId ?? (await homeOrganizationId(deps.prisma, actor));
    const membership = await deps.prisma.member.findFirst({
      where: { organizationId: targetOrgId, userId: actor.userId },
      select: { role: true },
    });
    if (!membership) {
      throw new WorkspaceModeError(403, "FORBIDDEN", "You do not belong to this organization.");
    }
    const admin = await isAdmin(deps, actor.userId);
    const info = await computeOrganizationWorkspaceState(deps, admin, targetOrgId);
    if (!info) {
      throw new WorkspaceModeError(404, "NOT_FOUND", "Organization not found.");
    }
    return info.state;
  });
}

export async function updateWorkspaceMode(
  deps: WorkspaceModeDeps,
  actor: Pick<Actor, "userId" | "spaceId">,
  input: {
    organizationId?: string;
    workspaceMode: WorkspaceMode;
    maxWorkers?: number;
    confirmed?: boolean;
  },
): Promise<WorkspaceModeState> {
  const result = await runAsSystem("update organization workspace mode", async () => {
    const targetOrgId = input.organizationId ?? (await homeOrganizationId(deps.prisma, actor));
    const membership = await deps.prisma.member.findFirst({
      where: { organizationId: targetOrgId, userId: actor.userId },
      select: { role: true },
    });
    if (!membership) {
      throw new WorkspaceModeError(403, "FORBIDDEN", "You do not belong to this organization.");
    }
    const role = organizationRole(membership.role);
    if (role !== "owner" && role !== "admin") {
      throw new WorkspaceModeError(
        403,
        "FORBIDDEN",
        "Only organization owners or admins can change workspace mode.",
      );
    }

    const admin = await isAdmin(deps, actor.userId);
    const info = await computeOrganizationWorkspaceState(deps, admin, targetOrgId);
    if (!info) {
      throw new WorkspaceModeError(404, "NOT_FOUND", "Organization not found.");
    }

    if (input.workspaceMode === "single") {
      await deps.prisma.organization.update({
        where: { id: targetOrgId },
        data: { workspaceMode: "single", maxWorkers: 1 },
      });
      return {
        name: info.name,
        state: { ...info.state, workspaceMode: "single" as const, maxWorkers: 1 },
      };
    }

    if (info.suspendedAt) {
      throw new WorkspaceModeError(
        403,
        "FORBIDDEN",
        "This organization is suspended and cannot enable Multi-Worker.",
      );
    }
    if (input.confirmed !== true) {
      throw new WorkspaceModeError(
        400,
        "CONFIRMATION_REQUIRED",
        "Explicit confirmation is required before enabling Multi-Worker mode.",
        "confirmed",
      );
    }

    const requestedMaxWorkers = input.maxWorkers ?? Math.min(2, info.state.planMaxWorkers);
    const validation = validateMultiWorkerActivation({
      multiWorkerEligible: info.state.multiWorkerEligible,
      planMaxWorkers: info.state.planMaxWorkers,
      walletBalanceCents: info.state.walletBalanceCents,
      minRequiredCreditsCents: info.state.minRequiredCreditsCents,
      maxWorkers: requestedMaxWorkers,
      skipCreditCheck: admin,
    });
    if (!validation.ok) {
      throw new WorkspaceModeError(
        validation.status,
        validation.code,
        validation.error,
        validation.field,
        {
          planMaxWorkers: info.state.planMaxWorkers,
          walletBalanceCents: info.state.walletBalanceCents,
          minRequiredCreditsCents: info.state.minRequiredCreditsCents,
        },
      );
    }

    await deps.prisma.organization.update({
      where: { id: targetOrgId },
      data: {
        workspaceMode: "multi_worker",
        maxWorkers: validation.maxWorkers,
      },
    });
    return {
      name: info.name,
      state: {
        ...info.state,
        workspaceMode: "multi_worker" as const,
        maxWorkers: validation.maxWorkers,
      },
    };
  });

  await recordAuditEvent({
    action: "organization.workspace_mode.changed",
    actor: { type: "user", id: actor.userId },
    organizationId: result.state.organizationId,
    target: {
      type: "organization",
      id: result.state.organizationId,
      label: `${result.name} (${result.state.workspaceMode}, maxWorkers=${result.state.maxWorkers})`,
    },
  });
  void deps.events?.publishOrganizationChange?.(result.state.organizationId);
  return result.state;
}

type PlanEntitlementDeps = Pick<RouterDeps, "prisma" | "billing"> & {
  env: Pick<RouterDeps["env"], "adminEmails">;
};

export async function resolveOrganizationPlanCapabilities(
  deps: PlanEntitlementDeps,
  input: {
    userId: string;
    organizationId?: string | null;
    saasMode?: "byok" | "hosted_only";
    isAdmin?: boolean;
  },
): Promise<PlanCapabilities> {
  const billingEnabled = isBillingConfigured(deps.billing);
  const admin = input.isAdmin ?? (await isAdmin(deps, input.userId));
  let saasMode = input.saasMode;
  if (
    !saasMode &&
    "deploymentSettings" in deps.prisma &&
    deps.prisma.deploymentSettings?.findUnique
  ) {
    const settings = await deps.prisma.deploymentSettings
      .findUnique({ where: { id: "default" }, select: { saasMode: true } })
      .catch(() => null);
    saasMode = settings?.saasMode === "hosted_only" ? "hosted_only" : "byok";
  }
  saasMode ??= "byok";
  if (admin || !billingEnabled || saasMode !== "hosted_only" || !input.organizationId) {
    return resolvePlanCapabilities({
      saasMode,
      billingEnabled,
      isAdmin: admin,
    });
  }
  if (!("organization" in deps.prisma) || !deps.prisma.organization?.findFirst) {
    return resolvePlanCapabilities({
      saasMode,
      billingEnabled,
      isAdmin: admin,
    });
  }
  const org = await deps.prisma.organization.findFirst({
    where: { id: input.organizationId, ...LIVE_ORGANIZATION },
    select: WORKSPACE_MODE_ORG_SELECT,
  });
  if (!org) {
    return resolvePlanCapabilities({
      saasMode,
      billingEnabled,
      isAdmin: admin,
    });
  }
  const { planStatus, planTier } = await effectiveOrgPlan(deps.prisma, org);
  return resolvePlanCapabilities({
    planTier,
    planStatus,
    saasMode,
    billingEnabled,
    isAdmin: admin,
  });
}

export async function assertCanCreateOrganization(
  deps: PlanEntitlementDeps,
  userId: string,
): Promise<void> {
  if (!isBillingConfigured(deps.billing)) return;
  if (await isAdmin(deps, userId)) return;
  if (!("member" in deps.prisma) || !deps.prisma.member?.findMany) return;
  const memberships = await runAsSystem("check plan entitlements for organization creation", () =>
    deps.prisma.member.findMany({
      where: { userId },
      select: { organizationId: true },
    }),
  );
  if (memberships.length === 0) return;
  for (const membership of memberships) {
    const capabilities = await resolveOrganizationPlanCapabilities(deps, {
      userId,
      organizationId: membership.organizationId,
    });
    if (capabilities.canCreateOrganizations) return;
  }
  throw new ORPCError("FORBIDDEN", {
    message: "Upgrade to Pro or Max to create organizations.",
  });
}

export async function assertCanCreateBotInSpace(
  deps: PlanEntitlementDeps,
  actor: Pick<Actor, "userId" | "spaceId">,
): Promise<void> {
  if (!isBillingConfigured(deps.billing)) return;
  if (await isAdmin(deps, actor.userId)) return;
  const membership =
    "member" in deps.prisma && deps.prisma.member
      ? await organizationForMember(deps.prisma, {
          spaceId: actor.spaceId,
          userId: actor.userId,
        }).catch(() => null)
      : null;
  const capabilities = await resolveOrganizationPlanCapabilities(deps, {
    userId: actor.userId,
    organizationId: membership?.organizationId,
  });
  if (!capabilities.singleBotOnly) return;
  if (!("bot" in deps.prisma) || !deps.prisma.bot?.count) return;
  const activeBots = await runAsSystem("count active bots in space", () =>
    deps.prisma.bot.count({
      where: { spaceId: actor.spaceId, archivedAt: null },
    }),
  );
  if (activeBots >= capabilities.maxBots) {
    throw new ORPCError("FORBIDDEN", {
      message: "Upgrade to Pro or Max to create more bots.",
    });
  }
}
