import { buildSkillMd } from "@rakazo/core";

const JEENORA_DOCS: ReadonlyArray<readonly [topics: string, url: string]> = [
  ["Getting started, first bot, what Jeenora Desk does", "https://jeenora.com/docs.md"],
  [
    "Creating bots, chatting, bot settings, sidebar, search",
    "https://jeenora.com/docs/bots-and-chats.md",
  ],
  [
    "Importing an OpenClaw, Hermes, Grok Bot or ChatGPT agent",
    "https://jeenora.com/docs/import-an-agent.md",
  ],
  [
    "Connecting apps and integrations (Gmail, GitHub, MCP tools)",
    "https://jeenora.com/docs/integrations.md",
  ],
  ["Slack, Telegram, WhatsApp and other chat apps", "https://jeenora.com/docs/messaging-apps.md"],
  ["Routines, schedules and triggers", "https://jeenora.com/docs/routines.md"],
  ["The bot's computer, files, using your own computer", "https://jeenora.com/docs/computer.md"],
  ["Memory", "https://jeenora.com/docs/memory.md"],
  ["Skills", "https://jeenora.com/docs/skills.md"],
  ["Approvals, Allow and Block lists", "https://jeenora.com/docs/approvals.md"],
  ["Group chats, bots working together, subagents", "https://jeenora.com/docs/groups.md"],
  ["Voice, calls, spoken replies", "https://jeenora.com/docs/voice-and-calls.md"],
  ["Models, providers, API keys, fallbacks, usage", "https://jeenora.com/docs/models.md"],
  ["Spaces", "https://jeenora.com/docs/spaces.md"],
  ["Saved credentials and website logins", "https://jeenora.com/docs/bot-secrets.md"],
  [
    "Account, preferences, data export, credits, plans, billing",
    "https://jeenora.com/docs/account.md",
  ],
  ["Desktop app", "https://jeenora.com/docs/desktop-app.md"],
  ["Mobile app", "https://jeenora.com/docs/mobile-app.md"],
  ["Bots that create and manage bots", "https://jeenora.com/docs/fleet-management.md"],
  ["Building a plugin", "https://jeenora.com/docs/build-a-plugin.md"],
  ["Self-hosting", "https://jeenora.com/docs/self-host.md"],
  ["Self-hosted server configuration", "https://jeenora.com/docs/self-host-configuration.md"],
  ["Release notes, what changed in each version", "https://jeenora.com/changelog.md"],
];

/** Fixed URLs, so fetching one can't carry anything out of a run. */
export const JEENORA_DOCS_URLS = JEENORA_DOCS.map(([, url]) => url);

/**
 * Built-in Agent Skills (SKILL.md recipes) available to every user.
 * Only generic how-tos; no account-specific content.
 * Descriptions show in the / picker (truncated at 72) and inject every turn in the skills catalog.
 */
const SKILLS: Array<{ name: string; description: string; body: string }> = [
  {
    name: "Grill Me",
    description: "Interview me relentlessly about a plan or design until we align.",
    body: `Interview the user relentlessly about every aspect of their plan or design until you reach a shared understanding. Walk down each branch of the decision tree, resolving dependencies between decisions one by one. For each question, provide your recommended answer.

Ask one question at a time.

If a question can be answered by exploring the codebase or available context, explore it instead of asking.`,
  },
  {
    name: "Jeenora Desk",
    description: "What Jeenora Desk is and how to use it: chat apps, computers, billing, hosting",
    body: `Answer questions about Jeenora Desk itself from its docs. Fetch the matching page with web_fetch before answering, then answer briefly in your own words and link the page. If fetching fails or is unavailable, answer only what this index says and link the page. Never invent menus, buttons, or steps the page doesn't show. Account-specific facts (credit balance, plan, usage) aren't in the docs: point to the screen that shows them.

${JEENORA_DOCS.map(([topics, url]) => `- ${topics}: ${url}`).join("\n")}

In the release notes, entries under Unreleased are not in a release yet, and a self-hosted server may run an older release than the newest one listed.

Jeenora Desk is powered by open-source software (Apache-2.0).`,
  },
];

export const BUILTIN_AGENT_SKILLS: Array<{
  name: string;
  description: string;
  content: string;
}> = SKILLS.map(({ name, description, body }) => ({
  name,
  description,
  content: buildSkillMd({ name, description, body }),
}));
