import { catalogModelPrice } from "../../models/catalog-model-price.js";
import { deploymentModelProviders } from "../../models/deployment-model.js";

/** Credential providers outside the model catalog, with the environment keys that connect them. */
const SERVICE_PROVIDERS = [
  { category: "sandbox", provider: "e2b", label: "E2B Sandboxes", envKeys: ["E2B_API_KEY"] },
  {
    category: "sandbox",
    provider: "daytona",
    label: "Daytona Workspaces",
    envKeys: ["DAYTONA_API_KEY"],
  },
  {
    category: "media",
    provider: "media",
    label: "Media Generation",
    envKeys: ["MEDIA_GENERATION_API_KEY"],
  },
  {
    category: "voice",
    provider: "voice",
    label: "Live Voice Provider",
    envKeys: ["OPENAI_API_KEY", "GEMINI_API_KEY"],
  },
  {
    category: "search",
    provider: "web",
    label: "Web Search",
    envKeys: ["PARALLEL_API_KEY", "KEENABLE_API_KEY"],
  },
] as const;

function providerCatalog() {
  return [
    ...deploymentModelProviders().map((entry) => ({
      category: "ai_model",
      provider: entry.id,
      label: entry.name,
      envKeys: [] as string[],
      availableModels: entry.models,
    })),
    ...SERVICE_PROVIDERS.map((entry) => ({
      ...entry,
      envKeys: [...entry.envKeys],
      availableModels: undefined,
    })),
  ];
}

import type { PlatformTokenRates } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";

type ProviderPrices = NonNullable<PlatformTokenRates["providerPrices"]>;

const PRICE_CACHE_MS = 6 * 60 * 60 * 1000;
const PUBLISHED_CHECKED_AT = "2026-12-20";

/** Published E2B rates: https://e2b.dev/pricing */
const E2B_PUBLISHED = { vcpuHourUsd: 0.0504, gibHourUsd: 0.0162 };
/** The computer template reserves 2 vCPU and 4 GiB. */
const E2B_COMPUTER = { vcpu: 2, gib: 4 };
/** Composio platform pricing: https://composio.dev/pricing/platform, Pro overage per tool call. */
const COMPOSIO_PUBLISHED_PER_CALL_USD = 0.0003;

const pageCache = new Map<string, { expiresAt: number; text: string }>();

async function readPage(url: string, fetchImpl: typeof fetch): Promise<string | null> {
  const cached = pageCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.text;
  try {
    const response = await fetchImpl(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(6_000),
      headers: { accept: "text/html" },
    });
    if (!response.ok) return null;
    const text = await response.text();
    pageCache.set(url, { expiresAt: Date.now() + PRICE_CACHE_MS, text });
    return text;
  } catch {
    return null;
  }
}

function stripHtml(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
}

async function e2bHourlyPrice(fetchImpl: typeof fetch) {
  const page = await readPage("https://e2b.dev/pricing", fetchImpl);
  const text = page ? stripHtml(page) : "";
  const vcpu = text.match(/vCPU[^$]{0,80}\$([0-9.]+)\s*(?:per\s*)?(?:vCPU-)?(?:\/\s*)?hour/i);
  const perSecond = text.match(/1\s*\|?\s*Hobby\s*\/\s*Pro\s*\|?\s*\$([0-9.]+)\/s/i);
  const memory = text.match(/(?:RAM|Memory)[^$]{0,120}\$0?\.0*([0-9.]+)\s*(?:per\s*)?GiB/i);
  let vcpuHour = E2B_PUBLISHED.vcpuHourUsd;
  let gibHour = E2B_PUBLISHED.gibHourUsd;
  let live = false;
  if (perSecond?.[1]) {
    vcpuHour = Number(perSecond[1]) * 3600;
    live = true;
  } else if (vcpu?.[1] && Number(vcpu[1]) > 0 && Number(vcpu[1]) < 1) {
    vcpuHour = Number(vcpu[1]);
    live = true;
  }
  void memory;
  const memorySecond = text.match(/0\.5\s*\|?\s*Hobby\s*\/\s*Pro\s*\|?\s*\$([0-9.]+)\/s/i);
  if (memorySecond?.[1]) gibHour = Number(memorySecond[1]) * 2 * 3600;
  const usd = E2B_COMPUTER.vcpu * vcpuHour + E2B_COMPUTER.gib * gibHour;
  return {
    hourMicros: Math.round(usd * 1_000_000),
    source: live ? "E2B pricing page" : "E2B published price list",
    checkedAt: live ? new Date().toISOString() : PUBLISHED_CHECKED_AT,
    fromPage: live,
  };
}

async function composioCallPrice(fetchImpl: typeof fetch) {
  const page = await readPage("https://composio.dev/pricing/platform", fetchImpl);
  const text = page ? stripHtml(page) : "";
  const match = text.match(/then\s+\$([0-9.]+)\s+per call/i);
  const live = Boolean(match?.[1] && Number(match[1]) > 0);
  const usd = live ? Number(match![1]) : COMPOSIO_PUBLISHED_PER_CALL_USD;
  return {
    microsPerCall: Math.round(usd * 1_000_000),
    source: live ? "Composio pricing page" : "Composio published price list",
    checkedAt: live ? new Date().toISOString() : PUBLISHED_CHECKED_AT,
    fromPage: live,
    usageMatch: "composio",
    freeUsage: ["SEARCH_TOOLS", "GET_TOOL_SCHEMAS"],
  };
}

function modelPrice(provider: string, modelId: string) {
  const model = catalogModelPrice(provider, modelId);
  const perMillion = (usd: number | null) =>
    usd === null || !Number.isFinite(usd) ? null : Math.round(usd * 1_000_000);
  return {
    provider: model.provider,
    id: model.id,
    label: model.label,
    inputMicrosPerMillion: perMillion(model.input),
    outputMicrosPerMillion: perMillion(model.output),
    cacheReadMicrosPerMillion: perMillion(model.cacheRead),
    source: "Model catalog",
    checkedAt: new Date().toISOString(),
  };
}

async function connectedProviders(prisma: PrismaClient) {
  const catalog = providerCatalog();
  const [credentials, settings, composio] = await runAsSystem(
    "read connected providers for token prices",
    () =>
      Promise.all([
        typeof prisma.deploymentCredential?.findMany === "function"
          ? prisma.deploymentCredential.findMany({
              where: { enabled: true },
              select: { category: true, provider: true, isDefault: true },
            })
          : [],
        typeof prisma.deploymentSettings?.findUnique === "function"
          ? prisma.deploymentSettings.findUnique({
              where: { id: "default" },
              select: {
                defaultModelProvider: true,
                defaultModelId: true,
                deploymentModelProvider: true,
                deploymentModelId: true,
                computerProvider: true,
              },
            })
          : null,
        typeof prisma.integrationProviderConfig?.findUnique === "function"
          ? prisma.integrationProviderConfig.findUnique({
              where: { id: "composio" },
              select: { id: true },
            })
          : null,
      ]),
  );
  const connected = (category: string, provider: string) =>
    credentials.some((row) => row.category === category && row.provider === provider) ||
    catalog.some(
      (item) =>
        item.category === category &&
        item.provider === provider &&
        item.envKeys.length > 0 &&
        item.envKeys.some((key) => Boolean(process.env[key]?.trim())),
    );
  return {
    credentials,
    settings,
    composio: Boolean(composio) || Boolean(process.env.COMPOSIO_API_KEY?.trim()),
    connected,
  };
}

/** Prices of the default model and the third-party services connected in admin credentials. */
export async function readConnectedProviderPrices(
  prisma: PrismaClient,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ProviderPrices> {
  const { credentials, settings, composio, connected } = await connectedProviders(prisma);
  const prices: ProviderPrices = { integrations: [], other: [] };

  let modelProvider = settings?.defaultModelProvider ?? settings?.deploymentModelProvider ?? null;
  let modelId = settings?.defaultModelId ?? settings?.deploymentModelId ?? null;
  if (!modelProvider || !modelId) {
    const fallback =
      credentials.find((row) => row.category === "ai_model" && row.isDefault) ??
      credentials.find((row) => row.category === "ai_model");
    if (fallback) {
      modelProvider = fallback.provider;
      const provider = providerCatalog().find(
        (item) => item.category === "ai_model" && item.provider === fallback.provider,
      );
      modelId = provider?.availableModels?.[0]?.id ?? null;
    }
  }
  prices.model = modelProvider && modelId ? modelPrice(modelProvider, modelId) : null;

  const sandbox =
    settings?.computerProvider ??
    credentials.find((row) => row.category === "sandbox" && row.isDefault)?.provider ??
    credentials.find((row) => row.category === "sandbox")?.provider ??
    (connected("sandbox", "e2b") ? "e2b" : null);
  if (sandbox === "e2b") {
    const price = await e2bHourlyPrice(fetchImpl);
    prices.computer = { provider: "e2b", label: "E2B", ...price };
  } else if (sandbox && sandbox !== "default") {
    const label =
      providerCatalog().find((item) => item.category === "sandbox" && item.provider === sandbox)
        ?.label ?? sandbox;
    prices.computer = {
      provider: sandbox,
      label,
      hourMicros: null,
      source: null,
      checkedAt: null,
    };
  }

  if (composio) {
    const price = await composioCallPrice(fetchImpl);
    prices.integrations = [{ provider: "composio", label: "Composio", ...price }];
  }

  for (const category of ["voice", "media", "search"] as const) {
    const item = providerCatalog().find((entry) => entry.category === category);
    if (item && connected(category, item.provider)) {
      prices.other?.push({ key: category, category, label: item.label });
    }
  }
  return prices;
}
