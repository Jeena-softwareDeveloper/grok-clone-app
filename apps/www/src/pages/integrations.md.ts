import type { APIRoute } from "astro";
import { markdownResponse } from "../agent-content";

const INTEGRATIONS_MARKDOWN = `# Connect apps

See [Jeenora Desk integrations](https://jeenora.com/docs/integrations/).
`;

export const GET: APIRoute = ({ request }) =>
  markdownResponse(INTEGRATIONS_MARKDOWN, request.method);
