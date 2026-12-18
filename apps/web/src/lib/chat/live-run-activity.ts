import { useLingui } from "@lingui/react/macro";
import { useNow, useTimeout } from "@rakazo/chat-ui/hooks";
import type { MessageBlock } from "@rakazo/contracts";
import { formatCompactDuration, liveRunActivity } from "@rakazo/core";
import { useState } from "react";

/** The shortest time a working line stays up, so quick steps do not flicker past unread. */
const MIN_LINE_MS = 700;

interface LiveActivityView {
  dialogue: string;
  /** The running tool's name, when the line does not already say it. */
  detail?: string;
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
  const { t } = useLingui();
  const activity = liveRunActivity(messages);
  let dialogue: string;
  if (activity?.text) dialogue = activity.text;
  else if (activity?.phase === "thinking") dialogue = t`Thinking…`;
  else if (activity?.phase === "tool") dialogue = t`Running a step…`;
  else if (activity?.phase === "waiting") dialogue = t`Still working…`;
  else dialogue = routine ? t`Running ${routine}…` : t`Getting ready…`;
  const detail =
    activity?.detail && !dialogue.toLowerCase().includes(activity.detail.toLowerCase())
      ? activity.detail
      : undefined;
  const line = useSteadyLine({ dialogue, detail });

  const now = useNow(1000);
  const started = startedAt ? Date.parse(startedAt) : Number.NaN;
  const local = Number.isFinite(started) ? Math.floor((now - started) / 1000) : 0;
  // The server's count covers a client clock running behind the server's.
  const seconds = Math.max(local, activity?.elapsedSec ?? 0);
  return { ...line, elapsed: seconds >= 1 ? formatCompactDuration(seconds * 1000) : null };
}

type Line = { dialogue: string; detail?: string };

function useSteadyLine(next: Line): Line {
  const [shown, setShown] = useState(() => ({ line: next, at: Date.now() }));
  const key = `${next.dialogue}\n${next.detail ?? ""}`;
  const changed = key !== `${shown.line.dialogue}\n${shown.line.detail ?? ""}`;
  useTimeout(
    () => setShown({ line: next, at: Date.now() }),
    changed ? Math.max(0, shown.at + MIN_LINE_MS - Date.now()) : null,
    key,
  );
  return shown.line;
}
