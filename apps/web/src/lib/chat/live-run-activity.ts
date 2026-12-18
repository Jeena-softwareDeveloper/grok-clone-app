import { useLingui } from "@lingui/react/macro";
import { useNow, useTimeout } from "@rakazo/chat-ui/hooks";
import type { MessageBlock } from "@rakazo/contracts";
import { formatCompactDuration, liveRunActivity } from "@rakazo/core";
import { useState } from "react";

/** The shortest time a working line stays up, so quick steps do not flicker past unread. */
const MIN_LINE_MS = 700;

interface LiveActivityView {
  dialogue: string;
  /** How long the run has been going, once it is a second old. */
  elapsed: string | null;
}

/**
 * Maps internal tool/progress activity into a short, non-technical human phrase
 * so raw commands, paths, URLs, and tool identifiers never leak into the status row.
 */
function friendlyActivityDialogue({
  text,
  detail,
  phase,
  routine,
  t,
}: {
  text: string;
  detail: string;
  phase: string | undefined;
  routine: string | undefined;
  t: ReturnType<typeof useLingui>["t"];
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

/**
 * What a working run is doing right now, in words: its newest working line, or the phase it is
 * in when that line has no text. Render it only while the run works: the elapsed time ticks.
 */
export function useLiveActivityView({
  messages,
  startedAt,
  routine,
}: {
  messages: readonly { id: string; blocks: readonly MessageBlock[] }[];
  startedAt: string | null | undefined;
  routine?: string;
}): LiveActivityView {
  const { t } = useLingui();
  const activity = liveRunActivity(messages);
  const nextDialogue = friendlyActivityDialogue({
    text: activity?.text ?? "",
    detail: activity?.detail ?? "",
    phase: activity?.phase,
    routine,
    t,
  });
  const dialogue = useSteadyLine(nextDialogue);

  const now = useNow(1000);
  const started = startedAt ? Date.parse(startedAt) : Number.NaN;
  const local = Number.isFinite(started) ? Math.floor((now - started) / 1000) : 0;
  // The server's count covers a client clock running behind the server's.
  const seconds = Math.max(local, activity?.elapsedSec ?? 0);
  return { dialogue, elapsed: seconds >= 1 ? formatCompactDuration(seconds * 1000) : null };
}

function useSteadyLine(next: string): string {
  const [shown, setShown] = useState(() => ({ line: next, at: Date.now() }));
  const changed = next !== shown.line;
  useTimeout(
    () => setShown({ line: next, at: Date.now() }),
    changed ? Math.max(0, shown.at + MIN_LINE_MS - Date.now()) : null,
    next,
  );
  return shown.line;
}
