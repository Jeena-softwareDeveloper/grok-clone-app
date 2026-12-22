import { readConnectedProviderPrices } from "@rakazo/adapters";
import { describe, expect, it } from "vitest";
import { readConnectedProviderPrices as apiPrices } from "./provider-prices.js";

describe("admin provider prices", () => {
  it("uses the shared provider price lookup", () => {
    expect(apiPrices).toBe(readConnectedProviderPrices);
  });
});
