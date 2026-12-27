import type { APIRoute } from "astro";
import { markdownResponse } from "../agent-content";
import { BRAND_LOGOS } from "../brand";

const BRAND_MARKDOWN = `# Brand

Use these files when you write about Jeenora Desk.

${BRAND_LOGOS.map((logo) => `- [${logo.name}](https://jeenora.com${logo.file}) (${logo.format})`).join("\n")}
`;

export const GET: APIRoute = ({ request }) => markdownResponse(BRAND_MARKDOWN, request.method);
