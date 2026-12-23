import { t } from "@lingui/core/macro";

/**
 * Maps internal tool/progress activity into a short, non-technical human phrase
 * so raw commands, paths, URLs, and tool identifiers never leak into the status row.
 */
export function friendlyLiveActivityLine({
  text,
  detail,
  phase,
  routine,
}: {
  text: string;
  detail: string;
  phase: string | undefined;
  routine: string | undefined;
}): string {
  if (phase === "thinking") return t`Thinking…`;

  const lower = text.toLowerCase();
  if (phase === "tool" || text) {
    if (text.startsWith("Running:") || detail === "Shell") {
      if (
        /\b(curl|wget|fetch|urllib|requests|http|https|ping|dig|nslookup|nc|netcat|network|socket)\b/i.test(
          text,
        )
      ) {
        return t`Checking network…`;
      }
      if (
        /\b(test|vitest|jest|pytest|playwright|build|lint|typecheck|tsc|biome|check)\b/i.test(text)
      ) {
        return t`Running checks…`;
      }
      if (/\b(npm|pnpm|yarn|pip|apt|brew)\s+(install|add|update)\b/i.test(text)) {
        return t`Installing packages…`;
      }
      return t`Working on it…`;
    }
    if (
      text.startsWith("Running on your computer:") ||
      text.startsWith("Looking at") ||
      text === "Operating the computer" ||
      /^(Computer|User computer)\b/i.test(detail)
    ) {
      return t`Working on computer…`;
    }
    if (text === "Attaching a screenshot") return t`Taking a screenshot…`;
    if (text.startsWith("Searching the web") || detail === "Web search") {
      return t`Searching the web…`;
    }
    if (
      text.startsWith("Opening page:") ||
      text.startsWith("Reading page:") ||
      text === "Reading the page" ||
      text === "Using the page" ||
      /^(Web fetch|Browser)/i.test(detail)
    ) {
      return t`Reading the web…`;
    }
    if (text === "Saving a note to memory") return t`Saving to memory…`;
    if (lower.includes("memory")) return t`Checking memory…`;
    if (text.startsWith("Scheduling routine:")) return t`Updating schedule…`;
    if (lower.includes("skill")) return t`Updating skills…`;
    if (text === "Rendering a chart") return t`Creating a chart…`;
    if (text === "Showing products") return t`Finding products…`;
    if (/page kit|your pages|page code/i.test(text)) return t`Building page…`;
    if (text.startsWith("Delegating to helper:") || text === "Checking your bots") {
      return t`Coordinating with team…`;
    }
    if (
      text.startsWith("Creating space:") ||
      text.startsWith("Creating group:") ||
      text.startsWith("Updating group:") ||
      text === "Organizing the sidebar"
    ) {
      return t`Organizing workspace…`;
    }
    if (text.startsWith("Writing ") || detail === "Write file") return t`Updating files…`;
    if (
      text.startsWith("Reading ") ||
      text.startsWith("Listing ") ||
      text.startsWith("Attaching ") ||
      text.startsWith("Opening ") ||
      detail === "Read file" ||
      detail === "List files"
    ) {
      return t`Reading files…`;
    }
    if (
      phase === "tool" ||
      text.startsWith("Using ") ||
      text.startsWith("Connecting MCP") ||
      text.startsWith("Removing MCP") ||
      text === "Finding a tool"
    ) {
      return t`Working on it…`;
    }
    return text;
  }

  if (phase === "waiting") return t`Still working…`;
  return routine ? t`Running ${routine}…` : t`Getting ready…`;
}
