import type { MessageBlock } from "@rakazo/contracts";
import { LiveActivityPhase } from "@rakazo/contracts";

type ProgressBlock = Extract<MessageBlock, { kind: "progress" }>;
type ActivityLine = Pick<ProgressBlock, "phase" | "detail" | "status" | "elapsedSec">;

/** What a new activity line says about itself. */
export function progressActivityLine(payload: Record<string, unknown> | undefined): ActivityLine {
  const phase = LiveActivityPhase.safeParse(payload?.phase).data;
  const detail = phase === "tool" ? payload?.detail : undefined;
  const status = phase ? payload?.status : undefined;
  const elapsedSec = elapsedSeconds(payload?.elapsedSec);
  return {
    ...(phase ? { phase } : {}),
    ...(typeof detail === "string" && detail ? { detail } : {}),
    ...(typeof status === "string" && status ? { status } : {}),
    ...(elapsedSec === undefined ? {} : { elapsedSec }),
  };
}

/** A tool call arriving under an activity line keeps what that line said. */
export function carriedActivityLine(tail: MessageBlock | undefined): ActivityLine {
  if (tail?.kind !== "progress") return {};
  const { phase, detail, status, elapsedSec } = tail;
  return {
    ...(phase ? { phase } : {}),
    ...(detail ? { detail } : {}),
    ...(status ? { status } : {}),
    ...(elapsedSec === undefined ? {} : { elapsedSec }),
  };
}

function elapsedSeconds(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/**
 * The run is still going: the working line keeps what it says and learns the time. Text the bot
 * is writing needs no reminder; anything else shows that the run is waiting on something.
 */
export function withHeartbeat(current: readonly MessageBlock[], elapsed: unknown): MessageBlock[] {
  const elapsedSec = elapsedSeconds(elapsed);
  const tail = current.at(-1);
  if (tail?.kind === "progress" && !tail.activity) return [...current];
  if (tail?.kind === "progress") {
    return [...current.slice(0, -1), elapsedSec === undefined ? tail : { ...tail, elapsedSec }];
  }
  return [
    ...current,
    {
      kind: "progress",
      text: "",
      activity: true,
      phase: "waiting",
      ...(elapsedSec === undefined ? {} : { elapsedSec }),
    },
  ];
}

/** The tool status line the newest live message is showing ("Searching the web: …"), if any. */
export function liveActivityLine(
  messages: readonly { id: string; blocks: readonly MessageBlock[] }[],
): string | undefined {
  return liveRunActivity(messages)?.text || undefined;
}

/**
 * What the newest live message's working line says the run is doing, read the same way from
 * live events and from a reloaded snapshot. Nothing while the bot writes its reply. `phase` is
 * missing on the bot's own status note, and `text` on a line that leaves the words to clients.
 */
export function liveRunActivity(
  messages: readonly { id: string; blocks: readonly MessageBlock[] }[],
): (ActivityLine & Pick<ProgressBlock, "text">) | undefined {
  const live = messages.findLast((message) => message.id.startsWith("progress:"));
  const tail = live?.blocks.at(-1);
  if (tail?.kind !== "progress" || !tail.activity) return undefined;
  const text = tail.text.trim();
  if (!text && !tail.phase) return undefined;
  return { ...carriedActivityLine(tail), text };
}
