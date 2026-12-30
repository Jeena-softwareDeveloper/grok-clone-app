import { HOSTED_TOP_UP_PRESETS_MINOR } from "./platform-tokens.js";

/** Android application id of the Play Store build. */
export const PLAY_PACKAGE_NAME = "com.jeenora.desk";

type PlaySubscriptionProduct = {
  productId: string;
  kind: "subscription";
  planId: "pro" | "max";
  interval: "month";
};

type PlayTopUpProduct = {
  productId: string;
  kind: "top_up";
  amountMinor: number;
};

type PlayProduct = PlaySubscriptionProduct | PlayTopUpProduct;

/**
 * Play Console product ids for the hosted plans and INR credit packs.
 * Yearly products are omitted until they exist in Play Console.
 */
const PLAY_PRODUCTS: readonly PlayProduct[] = [
  { productId: "pro_monthly", kind: "subscription", planId: "pro", interval: "month" },
  { productId: "max_monthly", kind: "subscription", planId: "max", interval: "month" },
  { productId: "credits_inr_299", kind: "top_up", amountMinor: HOSTED_TOP_UP_PRESETS_MINOR.inr[0] },
  { productId: "credits_inr_599", kind: "top_up", amountMinor: HOSTED_TOP_UP_PRESETS_MINOR.inr[1] },
  { productId: "credits_inr_999", kind: "top_up", amountMinor: HOSTED_TOP_UP_PRESETS_MINOR.inr[2] },
  {
    productId: "credits_inr_1999",
    kind: "top_up",
    amountMinor: HOSTED_TOP_UP_PRESETS_MINOR.inr[3],
  },
];

export function playProduct(productId: string): PlayProduct | undefined {
  return PLAY_PRODUCTS.find((product) => product.productId === productId);
}
