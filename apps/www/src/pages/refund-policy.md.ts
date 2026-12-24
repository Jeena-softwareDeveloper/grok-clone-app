import type { APIRoute } from "astro";
import { markdownResponse } from "../agent-content";
import { LEGAL_PAGES, legalMarkdown } from "../legal";

export const GET: APIRoute = ({ request }) =>
  markdownResponse(legalMarkdown(LEGAL_PAGES["refund-policy"]), request.method);
