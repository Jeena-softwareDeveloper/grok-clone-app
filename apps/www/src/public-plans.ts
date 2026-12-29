import { readBoundedJsonResponse } from "../../../packages/core/src/primitives/http-response.js";
import { APP_URL } from "./site";

export const PUBLIC_PLANS_URL = `${APP_URL}/api/public/plans`;
export const PUBLIC_PLANS_TIMEOUT_MS = 5_000;
export const MAX_PUBLIC_PLANS_RESPONSE_BYTES = 64 * 1024;

export type PublicPlan = {
  id: string;
  name: string;
  description: string;
  kind: string;
  currency: string;
  monthlyPriceMinor: number | null;
  annualPriceMinor: number | null;
  features: string[];
};

export function parsePublicPlans(payload: unknown): PublicPlan[] | null {
  if (!payload || typeof payload !== "object" || !("plans" in payload)) return null;
  const plans = (payload as { plans: unknown }).plans;
  if (!Array.isArray(plans)) return null;
  const parsed: PublicPlan[] = [];
  for (const entry of plans) {
    const plan = parsePublicPlan(entry);
    if (!plan) return null;
    parsed.push(plan);
  }
  return parsed;
}

function parsePublicPlan(entry: unknown): PublicPlan | null {
  if (!entry || typeof entry !== "object") return null;
  const plan = entry as Record<string, unknown>;
  if (typeof plan.id !== "string" || typeof plan.name !== "string") return null;
  if (typeof plan.currency !== "string" || typeof plan.kind !== "string") return null;
  const features = Array.isArray(plan.features)
    ? plan.features.filter((feature): feature is string => typeof feature === "string")
    : [];
  return {
    id: plan.id,
    name: plan.name,
    description: typeof plan.description === "string" ? plan.description : "",
    kind: plan.kind,
    currency: plan.currency,
    monthlyPriceMinor: minorAmount(plan.monthlyPriceMinor),
    annualPriceMinor: minorAmount(plan.annualPriceMinor),
    features,
  };
}

function minorAmount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function formatPlanPrice(plan: PublicPlan): { price: string; note?: string } {
  if (plan.kind === "credit_pack") {
    if (plan.monthlyPriceMinor === null) {
      return { price: "Top-up", note: plan.description || undefined };
    }
    return {
      price: formatMoney(plan.monthlyPriceMinor, plan.currency),
      note: plan.description || undefined,
    };
  }
  if (plan.monthlyPriceMinor === null) {
    return { price: "Free", note: plan.description || undefined };
  }
  const price = `${formatMoney(plan.monthlyPriceMinor, plan.currency)}/mo`;
  if (plan.annualPriceMinor === null) {
    return { price, note: plan.description || undefined };
  }
  return {
    price,
    note: `${formatMoney(plan.annualPriceMinor, plan.currency)} billed yearly`,
  };
}

function formatMoney(minor: number, currency: string) {
  const rounded = Math.round(minor);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: rounded % 100 === 0 ? 0 : 2,
  }).format(rounded / 100);
}

export async function fetchPublicPlans(
  fetchImpl: typeof fetch = fetch,
): Promise<PublicPlan[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUBLIC_PLANS_TIMEOUT_MS);
  try {
    const response = await fetchImpl(PUBLIC_PLANS_URL, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      void response.body?.cancel();
      return null;
    }
    return parsePublicPlans(
      await readBoundedJsonResponse<unknown>(
        response,
        MAX_PUBLIC_PLANS_RESPONSE_BYTES,
        controller.signal,
      ),
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function publicPlansMarkdown(plans: PublicPlan[] | null) {
  if (!plans || plans.length === 0) {
    return `# Jeenora Desk pricing

Hosted plans are listed at ${PUBLIC_PLANS_URL}. Sign in at ${APP_URL} to subscribe.
`;
  }
  const sections = plans.map((plan) => {
    const { price, note } = formatPlanPrice(plan);
    const features = plan.features.map((feature) => `- ${feature}`).join("\n");
    return `## ${plan.name}

${price}${note ? ` (${note})` : ""}

${plan.description ? `${plan.description}\n\n` : ""}${features}`.trimEnd();
  });
  return `# Jeenora Desk pricing

${sections.join("\n\n")}

[Open Jeenora Desk](${APP_URL})
`;
}
