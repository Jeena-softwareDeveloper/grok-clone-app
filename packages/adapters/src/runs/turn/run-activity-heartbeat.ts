import { RunHistoryWriteError } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { RunContext } from "../assembly/run-context.js";
import { holdsTransientProgress } from "../lifecycle/run-progress.js";

/** The runtime can go this quiet before the working line says the run is still going. */
const QUIET_MS = 3_500;
/** Each reminder is a stored thread event, so a long quiet stretch repeats slowly. */
const REPEAT_MS = 15_000;

export function runElapsedSec(startedAtMs: number, now = Date.now()): number {
  return Math.max(0, Math.floor((now - startedAtMs) / 1000));
}

/** When the run started, or this turn when an earlier attempt never recorded it. */
export function runStartedAtMs(ctx: Pick<RunContext, "run" | "state">): number {
  return ctx.run.startedAt?.getTime() ?? ctx.state.reply.turnStartedAtMs;
}

/**
 * Tells the open chat the run is alive while the runtime is quiet, such as during a long tool
 * call or a slow model reply, so the working line never looks hung. Every runtime event restarts
 * the wait. Runs nobody watches live get nothing.
 */
export function watchRunQuiet(ctx: RunContext) {
  const { deps, run, runId, bot } = ctx;
  const startedAtMs = runStartedAtMs(ctx);
  const unwatched =
    ctx.scripted ||
    holdsTransientProgress(ctx) ||
    ctx.groupReplyOptional ||
    ctx.allowSilentEmptyRun;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<unknown> = Promise.resolve();
  let stopped = false;
  const send = () =>
    deps.events
      .append({
        spaceId: run.spaceId,
        threadId: ctx.thread.id,
        botId: bot.id,
        type: "thread.progress",
        runId,
        lease: { owner: ctx.workerId, fence: ctx.fence },
        payload: { activity: true, heartbeat: true, elapsedSec: runElapsedSec(startedAtMs) },
      })
      .catch((error: unknown) => {
        if (!(error instanceof RunHistoryWriteError)) throw error;
      });
  const wait = (ms: number) => {
    clearTimeout(timer);
    if (stopped || unwatched) return;
    timer = setTimeout(() => {
      if (stopped || !ctx.state.lease.valid) return;
      sending = bestEffort("run.activity_heartbeat", sending.then(send));
      wait(REPEAT_MS);
    }, ms);
    timer.unref?.();
  };
  wait(QUIET_MS);
  return {
    touch: () => wait(QUIET_MS),
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await sending;
    },
  };
}
