import type { APIRoute } from "astro";
import { markdownResponse } from "../agent-content";
import { SUPPORT_EMAIL } from "../site";

const SUPPORT_MARKDOWN = `# Support

Email [${SUPPORT_EMAIL}](mailto:${SUPPORT_EMAIL}) and we will help with your Jeenora Desk account, billing, or apps.
`;

export const GET: APIRoute = ({ request }) => markdownResponse(SUPPORT_MARKDOWN, request.method);
