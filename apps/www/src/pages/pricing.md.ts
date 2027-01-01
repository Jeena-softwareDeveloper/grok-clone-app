import type { APIRoute } from "astro";
import { markdownResponse } from "../agent-content";
import { fetchPublicPlans, publicPlansMarkdown } from "../public-plans";

export const GET: APIRoute = async ({ request }) =>
  markdownResponse(publicPlansMarkdown(await fetchPublicPlans()), request.method);
