import { useLingui } from "@lingui/react/macro";
import { useNow, useTimeout } from "@rakazo/chat-ui/hooks";
import type { MessageBlock } from "@rakazo/contracts";
import { formatCompactDuration, liveRunActivity } from "@rakazo/core";
import { friendlyLiveActivityLine } from "@rakazo/i18n/activity";
import { useState } from "react";

/** The shortest time a working line stays up, so quick steps do not flicker past unread. */
const MIN_LINE_MS = 700;

interface LiveActivityView {
  dialogue: string;
  /** How long the run has been going, once it is a second old. */
  elapsed: string | null;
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
  const { i18n } = useLingui();
  const activity = liveRunActivity(messages);
  const nextDialogue = friendlyLiveActivityLine({
    text: activity?.text ?? "",
    detail: activity?.detail ?? "",
    status: activity?.status,
    phase: activity?.phase,
    routine,
  });
  void i18n.locale;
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
