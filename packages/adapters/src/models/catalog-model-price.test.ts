import { describe, expect, it } from "vitest";
import { catalogModelPrice } from "./catalog-model-price.js";

describe("catalog model price", () => {
  it("finds the Gemini 3 Flash market price from the model catalog", () => {
    const price = catalogModelPrice("google", "gemini-3-flash");
    expect(price.label).toContain("Gemini 3 Flash");
    expect(price.input).toBe(0.5);
    expect(price.output).toBe(3);
  });

  it("leaves an unknown model without a price", () => {
    const price = catalogModelPrice("google", "not-a-real-model");
    expect(price.input).toBeNull();
    expect(price.output).toBeNull();
  });
});
