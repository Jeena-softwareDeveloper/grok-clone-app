import type { APIRoute } from "astro";
import { markdownResponse } from "../../agent-content";
import { APP_URL } from "../../site";

const IOS_MARKDOWN = `# Jeenora Desk for iPhone

The iPhone app uses the same Jeenora Desk account as the web app.

[Open Jeenora Desk on the web](${APP_URL})

[See every download](https://jeenora.com/download/)
`;

export const GET: APIRoute = ({ request }) => markdownResponse(IOS_MARKDOWN, request.method);
