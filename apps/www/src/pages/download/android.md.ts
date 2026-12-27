import type { APIRoute } from "astro";
import { markdownResponse } from "../../agent-content";
import { APP_URL } from "../../site";

const ANDROID_MARKDOWN = `# Jeenora Desk for Android

The Android app uses the same Jeenora Desk account as the web app.

[Open Jeenora Desk on the web](${APP_URL})

[See every download](https://jeenora.com/download/)
`;

export const GET: APIRoute = ({ request }) => markdownResponse(ANDROID_MARKDOWN, request.method);
