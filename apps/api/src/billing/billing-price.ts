import type { BillingPrice, BillingProvider } from "@rakazo/adapter-kit";
import { getLogger } from "@rakazo/logging";

const PRICE_CACHE_MS = 60 * 60 * 1000;

/** Cached provider price; a failed lookup returns null and leaves the last good price unused. */
export function createBillingPriceLookup(provider: BillingProvider) {
  let cachedPrice: { value: BillingPrice; expiresAt: number } | undefined;
  return async function price(): Promise<BillingPrice | null> {
    if (cachedPrice && cachedPrice.expiresAt > Date.now()) return cachedPrice.value;
    try {
      const value = await provider.getPrice();
      cachedPrice = { value, expiresAt: Date.now() + PRICE_CACHE_MS };
      return value;
    } catch (error) {
      getLogger().error("billing price lookup failed", error);
      return null;
    }
  };
}
