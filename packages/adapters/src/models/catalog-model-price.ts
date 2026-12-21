import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { canonicalPiProviderId } from "@rakazo/contracts";
import { listPiCatalog } from "../runtime/pi/models/pi-models.js";

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Catalog price of a model in US dollars per 1M tokens. */
export function catalogModelPrice(provider: string, modelId: string) {
  const canonical = canonicalPiProviderId(provider);
  const providerModels = builtinModels()
    .getProviders()
    .filter((item) => canonicalPiProviderId(item.id) === canonical)
    .flatMap((item) => item.getModels());
  const wanted = normalize(modelId);
  const exact = providerModels.find((model) => normalize(model.id) === wanted);
  const labelMatch = providerModels.find((model) => normalize(model.name) === wanted);
  const preview = providerModels.filter((model) => normalize(model.id).startsWith(wanted));
  const model = exact ?? labelMatch ?? (preview.length === 1 ? preview[0] : undefined);
  const catalog = listPiCatalog().find(
    (entry) =>
      canonicalPiProviderId(entry.provider) === canonical &&
      normalize(entry.id) === normalize(model?.id ?? modelId),
  );
  return {
    provider: canonical,
    id: model?.id ?? modelId,
    label: catalog?.label ?? model?.name ?? modelId,
    input: model?.cost?.input ?? null,
    output: model?.cost?.output ?? null,
    cacheRead: model?.cost?.cacheRead ?? null,
  };
}
