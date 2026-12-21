import { describe, expect, it } from "vitest";
import { readConnectedProviderPrices } from "./provider-prices.js";

function prismaWith(options: { model?: string; computer?: string; composio?: boolean }) {
  return {
    deploymentCredential: {
      findMany: async () => [
        ...(options.computer
          ? [{ category: "sandbox", provider: options.computer, isDefault: true }]
          : []),
      ],
    },
    deploymentSettings: {
      findUnique: async () => ({
        defaultModelProvider: options.model ? "google" : null,
        defaultModelId: options.model ?? null,
        deploymentModelProvider: null,
        deploymentModelId: null,
        computerProvider: options.computer ?? null,
      }),
    },
    integrationProviderConfig: {
      findUnique: async () => (options.composio ? { id: "composio" } : null),
    },
  } as never;
}

const offlineFetch = (async () => {
  throw new Error("offline");
}) as typeof fetch;

describe("connected provider prices", () => {
  it("prices the default Gemini 3 Flash model and connected E2B and Composio services", async () => {
    const prices = await readConnectedProviderPrices(
      prismaWith({ model: "gemini-3-flash", computer: "e2b", composio: true }),
      offlineFetch,
    );
    expect(prices.model?.inputMicrosPerMillion).toBe(500_000);
    expect(prices.model?.outputMicrosPerMillion).toBe(3_000_000);
    expect(prices.computer?.provider).toBe("e2b");
    expect(prices.computer?.hourMicros).toBe(165_600);
    expect(prices.integrations?.[0]?.microsPerCall).toBe(300);
  });

  it("leaves out services that are not connected", async () => {
    const previous = process.env.COMPOSIO_API_KEY;
    delete process.env.COMPOSIO_API_KEY;
    try {
      const prices = await readConnectedProviderPrices(prismaWith({}), offlineFetch);
      expect(prices.model).toBeNull();
      expect(prices.computer ?? null).toBeNull();
      expect(prices.integrations).toEqual([]);
    } finally {
      if (previous !== undefined) process.env.COMPOSIO_API_KEY = previous;
    }
  });
});
