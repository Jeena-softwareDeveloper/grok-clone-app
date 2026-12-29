import { ACTIVE_RUN_STATUSES } from "@rakazo/core";
import { expireComputerExecutionLeases } from "../computers/computers.js";
import type { Prisma, PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { withTransactionRetry } from "../database/transaction-retry.js";
import { cancelRunsInTransaction } from "../runs/cancel-runs.js";
import type { ThreadEvents } from "../threads/events.js";
import { appendEventInTransaction, transientRunEventsWhere } from "../threads/events.js";
import { releaseUnreadHandovers } from "../threads/thread-steering.js";

/** Whether an operator has suspended the Space's organization. A missing Space is not suspended. */
export async function spaceOrganizationSuspended(
  db: Pick<PrismaClient, "space">,
  spaceId: string,
): Promise<boolean> {
  if (typeof db.space?.findUnique !== "function") return false;
  const row = await runAsSystem("check space organization suspension", () =>
    db.space.findUnique({
      where: { id: spaceId },
      select: { organization: { select: { suspendedAt: true } } },
    }),
  );
  return Boolean(row?.organization?.suspendedAt);
}

/**
 * Stops the active runs of a suspended organization, one chat at a time, announcing each chat as
 * soon as it commits, and returns how many runs it cancelled. Pass `runId` to stop just that run.
 * A run working on a computer sees its cancellation at its next check and releases the computer
 * itself, like any stopped run.
 */
export async function cancelSuspendedOrganizationRuns(
  prisma: PrismaClient,
  events: Pick<ThreadEvents, "notify" | "publishSpaceChange">,
  organizationId: string,
  runId?: string,
): Promise<number> {
  // Admin requests run as the operator's Space, so customer runs are invisible without a bypass.
  return runAsSystem("cancel runs of a suspended organization", async () => {
    const spaces = await prisma.space.findMany({
      where: { organizationId },
      select: { id: true },
    });
    let cancelled = 0;
    for (const space of spaces) {
      cancelled += await cancelSuspendedSpaceRuns(prisma, events, space.id, runId);
    }
    return cancelled;
  });
}

async function cancelSuspendedSpaceRuns(
  prisma: PrismaClient,
  events: Pick<ThreadEvents, "notify" | "publishSpaceChange">,
  spaceId: string,
  runId?: string,
): Promise<number> {
  const where = {
    spaceId,
    status: { in: [...ACTIVE_RUN_STATUSES] },
    ...(runId ? { id: runId } : {}),
  };
  const threads = await prisma.run.findMany({
    where,
    distinct: ["threadId"],
    select: { threadId: true },
  });
  let cancelled = 0;
  for (const { threadId } of threads) {
    const stopped = await withTransactionRetry(() =>
      prisma.$transaction((tx) => cancelInThread(tx, threadId, where)),
    );
    if (!stopped) continue;
    cancelled += stopped.count;
    await events.notify(threadId, stopped.seq);
  }
  if (cancelled) await events.publishSpaceChange?.(spaceId, "runs");
  return cancelled;
}

async function cancelInThread(
  tx: Prisma.TransactionClient,
  threadId: string,
  where: Prisma.RunWhereInput & { spaceId: string },
): Promise<{ seq: number; count: number } | null> {
  await tx.$queryRaw`SELECT id FROM threads WHERE id = ${threadId} FOR UPDATE`;
  // Unsuspension can land between the caller's read and this lock.
  if (!(await spaceOrganizationSuspended(tx, where.spaceId))) return null;
  const runs = await tx.run.findMany({
    where: { ...where, threadId },
    select: {
      id: true,
      taskId: true,
      userId: true,
      spaceId: true,
      botId: true,
      status: true,
      leaseExpiresAt: true,
    },
  });
  const now = new Date();
  const cancelled = await cancelRunsInTransaction(tx, runs, now);
  if (!cancelled.length) return null;
  const idle = cancelled
    .filter(
      (run) =>
        (run.status !== "leased" && run.status !== "running") ||
        !run.leaseExpiresAt ||
        run.leaseExpiresAt <= now,
    )
    .map((run) => run.id);
  if (idle.length) await expireComputerExecutionLeases(tx, { runId: { in: idle } });
  let seq = 0;
  for (const run of cancelled) {
    const workerStopsBy = idle.includes(run.id) ? null : run.leaseExpiresAt;
    const event = await appendEventInTransaction(tx, {
      spaceId: run.spaceId,
      threadId,
      botId: run.botId,
      type: "run.cancelled",
      runId: run.id,
      payload: {
        reason: "organization_suspended",
        ...(workerStopsBy ? { workerStopsBy: workerStopsBy.toISOString() } : {}),
      },
    });
    seq = event.seq;
  }
  for (const run of cancelled) await releaseUnreadHandovers(tx, run.id);
  await tx.event.deleteMany({
    where: { runId: { in: cancelled.map((run) => run.id) }, ...transientRunEventsWhere() },
  });
  return { seq, count: cancelled.length };
}
