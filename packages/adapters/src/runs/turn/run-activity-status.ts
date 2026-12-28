import { redactSecrets } from "@rakazo/core";
import { narrationStatusLine } from "../lifecycle/user-progress.js";
import type { RuntimeEvent } from "./run-turn.js";

export interface ActivityStatus {
  /** What the bot last said it is doing. */
  current?: string;
  /** The working line of the step about to run, when that step named its own status. */
  explicit?: Record<string, unknown>;
}

/** The status a working line shows: the step's own, or the last one while the work goes on. */
export function nextActivityStatus(
  state: ActivityStatus,
  event: RuntimeEvent<"progress">,
  secrets: readonly string[],
): string | undefined {
  if (!event.activity) return undefined;
  if (event.phase === "thinking") return state.current;
  if (event.phase !== "tool") return undefined;
  const own = event.status ? narrationStatusLine(redactSecrets(event.status, secrets)) : "";
  state.explicit = undefined;
  if (own) state.current = own;
  else if (event.status === undefined) state.current = undefined;
  return state.current;
}
