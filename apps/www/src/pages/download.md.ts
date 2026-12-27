import type { APIRoute } from "astro";
import { markdownResponse } from "../agent-content";
import { ANDROID_APP_URL, APP_URL, IOS_APP_URL } from "../site";

const DOWNLOAD_MARKDOWN = `# Download Jeenora Desk

Use the web app now, or install the desktop and phone apps.

## Web

[Open Jeenora Desk](${APP_URL})

## Desktop

- [macOS](https://jeenora.com/api/download?platform=mac)
- [Windows](https://jeenora.com/api/download?platform=windows)
- [Linux](https://jeenora.com/api/download?platform=linux)

## Phone

- [iPhone](${IOS_APP_URL})
- [Android](${ANDROID_APP_URL})
`;

export const GET: APIRoute = ({ request }) => markdownResponse(DOWNLOAD_MARKDOWN, request.method);
