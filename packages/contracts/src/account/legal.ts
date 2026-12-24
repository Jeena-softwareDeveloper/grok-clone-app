import * as z from "zod";
import { AI_PRIVACY_URL } from "./ai-consent.js";

/** The pages a customer reads before paying or signing up; a deployment can point each elsewhere. */
export const LegalLinksSchema = z.object({
  privacy: z.string(),
  terms: z.string(),
  refunds: z.string(),
});
export type LegalLinks = z.infer<typeof LegalLinksSchema>;

export const DEFAULT_LEGAL_LINKS: LegalLinks = {
  privacy: AI_PRIVACY_URL,
  terms: "https://jeenora.com/terms/",
  refunds: "https://jeenora.com/refund-policy/",
};

/** The deployment's own addresses where it set them, the product's pages otherwise. */
export function legalLinks(overrides: Partial<LegalLinks> = {}): LegalLinks {
  return {
    privacy: overrides.privacy ?? DEFAULT_LEGAL_LINKS.privacy,
    terms: overrides.terms ?? DEFAULT_LEGAL_LINKS.terms,
    refunds: overrides.refunds ?? DEFAULT_LEGAL_LINKS.refunds,
  };
}
