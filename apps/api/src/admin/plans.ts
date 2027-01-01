import { ORPCError } from "@orpc/server";
import type { AdminPlan, AdminPlanUpsert } from "@rakazo/contracts";
import { platformTokensToMicros } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { currentPlatformTokenRates, recordSecurityEvent, runAsSystem } from "@rakazo/db";
import { saasPlanDto, seedDefaultSaasPlans } from "../billing/saas-plans.js";

export async function listAdminPlans(prisma: PrismaClient): Promise<AdminPlan[]> {
  const settings = await prisma.deploymentSettings.findUnique({
    where: { id: "default" },
    select: { billingCurrency: true },
  });
  await seedDefaultSaasPlans(prisma, settings?.billingCurrency ?? "inr");
  return runAsSystem("list admin SaaS plans", async () => {
    const rows = await prisma.saasPlan.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(saasPlanDto);
  });
}

const FIXED_PLAN_IDS = new Set(["base", "credits", "pro", "max"]);

export function assertAdminPlan(input: AdminPlanUpsert, existing = false): void {
  if (!existing && !FIXED_PLAN_IDS.has(input.id)) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Plans are fixed to Base, Credits, Pro and Max",
    });
  }
  if (input.monthlyPriceMinor != null && input.monthlyPriceMinor < 0) {
    throw new ORPCError("BAD_REQUEST", { message: "Price cannot be negative" });
  }
  if (input.annualPriceMinor != null && input.annualPriceMinor < 0) {
    throw new ORPCError("BAD_REQUEST", { message: "Annual price cannot be negative" });
  }
  if (input.annualPriceMinor === 0) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Enter an annual price greater than zero, or leave it blank",
    });
  }
  if (input.includedPlatformTokens != null && input.includedPlatformTokens < 0) {
    throw new ORPCError("BAD_REQUEST", { message: "Included tokens cannot be negative" });
  }
  if (input.id === "credits" && input.kind !== "credit_pack") {
    throw new ORPCError("BAD_REQUEST", { message: "Credits stays a credit pack" });
  }
  if (["base", "pro", "max"].includes(input.id) && input.kind !== "subscription") {
    throw new ORPCError("BAD_REQUEST", { message: "Base, Pro and Max stay subscriptions" });
  }
  if (!input.active) return;
  if (input.kind === "subscription") {
    if (!input.monthlyPriceMinor || input.monthlyPriceMinor <= 0) {
      throw new ORPCError("BAD_REQUEST", { message: "Enter a monthly price greater than zero" });
    }
    if (!input.includedPlatformTokens || input.includedPlatformTokens <= 0) {
      throw new ORPCError("BAD_REQUEST", { message: "Enter included tokens greater than zero" });
    }
    return;
  }
  if (!input.monthlyPriceMinor || input.monthlyPriceMinor <= 0) {
    throw new ORPCError("BAD_REQUEST", { message: "Enter a pack price greater than zero" });
  }
}

export async function upsertAdminPlan(
  prisma: PrismaClient,
  actor: { userId: string; spaceId: string },
  input: AdminPlanUpsert,
): Promise<AdminPlan> {
  const existing = await runAsSystem("read admin SaaS plan", () =>
    prisma.saasPlan.findUnique({ where: { id: input.id }, select: { id: true } }),
  );
  assertAdminPlan(input, Boolean(existing));
  const rate = await currentPlatformTokenRates(prisma);
  const saved = await runAsSystem("upsert admin SaaS plan", async () =>
    prisma.$transaction(async (tx) => {
      if (input.isDefaultStarter) {
        await tx.saasPlan.updateMany({
          where: { id: { not: input.id }, isDefaultStarter: true },
          data: { isDefaultStarter: false },
        });
      }
      return tx.saasPlan.upsert({
        where: { id: input.id },
        create: {
          id: input.id,
          name: input.name,
          description: input.description ?? null,
          kind: input.kind,
          currency: input.currency.toLowerCase(),
          monthlyPriceMinor: input.monthlyPriceMinor ?? null,
          annualPriceMinor: input.annualPriceMinor ?? null,
          includedCreditMicros:
            input.includedPlatformTokens !== undefined
              ? platformTokensToMicros(input.includedPlatformTokens, rate.microsPerToken)
              : BigInt(input.includedCreditCents) * 10_000n,
          includedPlatformTokens:
            input.includedPlatformTokens !== undefined
              ? BigInt(input.includedPlatformTokens)
              : null,
          computerAllowanceCents:
            input.includedPlatformTokens !== undefined ? 0 : input.computerAllowanceCents,
          computerSize: input.computerSize,
          providerPlanMonthlyId: input.providerPlanMonthlyId || null,
          providerPlanAnnualId: input.providerPlanAnnualId || null,
          features: input.features,
          sortOrder: input.sortOrder,
          active: input.active,
          isDefaultStarter: input.isDefaultStarter,
        },
        update: {
          name: input.name,
          description: input.description ?? null,
          kind: input.kind,
          currency: input.currency.toLowerCase(),
          monthlyPriceMinor: input.monthlyPriceMinor ?? null,
          annualPriceMinor: input.annualPriceMinor ?? null,
          includedCreditMicros:
            input.includedPlatformTokens !== undefined
              ? platformTokensToMicros(input.includedPlatformTokens, rate.microsPerToken)
              : BigInt(input.includedCreditCents) * 10_000n,
          includedPlatformTokens:
            input.includedPlatformTokens !== undefined
              ? BigInt(input.includedPlatformTokens)
              : null,
          computerAllowanceCents:
            input.includedPlatformTokens !== undefined ? 0 : input.computerAllowanceCents,
          computerSize: input.computerSize,
          providerPlanMonthlyId: input.providerPlanMonthlyId || null,
          providerPlanAnnualId: input.providerPlanAnnualId || null,
          features: input.features,
          sortOrder: input.sortOrder,
          active: input.active,
          isDefaultStarter: input.isDefaultStarter,
        },
      });
    }),
  );
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: { action: "admin.plans.upsert", planId: saved.id },
  });
  return saasPlanDto(saved);
}

export async function setAdminPlanActive(
  prisma: PrismaClient,
  actor: { userId: string; spaceId: string },
  input: { id: string; active: boolean },
): Promise<AdminPlan> {
  const existing = await runAsSystem("read admin SaaS plan", () =>
    prisma.saasPlan.findUnique({ where: { id: input.id } }),
  );
  if (!existing) throw new ORPCError("NOT_FOUND", { message: "Plan not found" });
  if (input.active) {
    assertAdminPlan({
      ...saasPlanDto(existing),
      description: existing.description,
      active: true,
    });
  }
  const saved = await runAsSystem("set admin SaaS plan visibility", () =>
    prisma.saasPlan.update({ where: { id: input.id }, data: { active: input.active } }),
  );
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: { action: "admin.plans.setActive", planId: saved.id, active: input.active },
  });
  return saasPlanDto(saved);
}

export async function archiveAdminPlan(
  prisma: PrismaClient,
  actor: { userId: string; spaceId: string },
  id: string,
): Promise<{ ok: true }> {
  await runAsSystem("archive admin SaaS plan", async () => {
    const existing = await prisma.saasPlan.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new ORPCError("NOT_FOUND", { message: "Plan not found" });
    await prisma.saasPlan.update({ where: { id }, data: { active: false } });
  });
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: { action: "admin.plans.archive", planId: id },
  });
  return { ok: true };
}
