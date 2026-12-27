import type { SaasPlanSummary } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import { Hono } from "hono";
import { listActiveSaasPlans } from "../billing/saas-plans.js";

const TOKEN_ALLOWANCE = /\d[\d,]*\s*tokens?\b/i;

/** Plans a visitor can see. Token allowances and provider plan ids stay off the public list. */
export function publicPlan(plan: SaasPlanSummary) {
  return {
    id: plan.id,
    name: plan.name,
    description: plan.description,
    kind: plan.kind,
    currency: plan.currency,
    monthlyPriceMinor: plan.monthlyPriceMinor,
    annualPriceMinor: plan.annualPriceMinor,
    computerSize: plan.computerSize,
    features: plan.features.filter((feature) => !TOKEN_ALLOWANCE.test(feature)),
    isDefaultStarter: plan.isDefaultStarter,
  };
}

export function publicPlanRoutes(prisma: PrismaClient) {
  const app = new Hono();
  app.get("/api/public/plans", async (c) => {
    const settings = await runAsSystem("read public plan currency", () =>
      prisma.deploymentSettings.findUnique({
        where: { id: "default" },
        select: { billingCurrency: true },
      }),
    );
    const plans = await listActiveSaasPlans(prisma, settings?.billingCurrency ?? "inr");
    c.header("Cache-Control", "public, max-age=60");
    return c.json({ plans: plans.filter((plan) => plan.active).map(publicPlan) });
  });
  return app;
}
