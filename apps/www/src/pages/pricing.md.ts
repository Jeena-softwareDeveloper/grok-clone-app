import type { APIRoute } from "astro";
import { markdownResponse } from "../agent-content";

export const GET: APIRoute = ({ request }) =>
  markdownResponse(
    `# Jeenora Desk pricing

Hosted plans are set in the Jeenora Desk admin panel. Sign in at https://desk.jeenora.com to see the current plans and prices.
`,
    request.method,
  );
