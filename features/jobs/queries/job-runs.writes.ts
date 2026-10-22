import { and, desc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { jobRuns } from "@/database/schema";

/** What a claim found: this run may go ahead, or another run of the job is still going. */
export type JobRunClaim =
  | { claimed: true; id: string }
  | { claimed: false; id: string; runningId: string; runningSince: Date };

/**
 * Claims a run of a job: one job_run row per run. Runs of the same job are
 * serialized by a transaction-scoped advisory lock, so two cron calls at
 * once can't both see "nothing running" and start.
 * - A run that never finished and started at or before `staleBefore` died
 *   (the function timed out): it is closed as failed, so it never blocks.
 * - Another run still going: this one is recorded as skipped (finished at
 *   once) and isn't claimed.
 * - Otherwise a new row is opened, with no finished_at until finishJobRun.
 */
export async function claimJobRun(
  tx: Tx,
  r: { job: string; now: Date; staleBefore: Date }
): Promise<JobRunClaim> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`job_run:${r.job}`}))`);
  await tx
    .update(jobRuns)
    .set({
      finishedAt: r.now,
      ok: false,
      error: "Never finished (the function timed out or crashed).",
    })
    .where(
      and(eq(jobRuns.job, r.job), isNull(jobRuns.finishedAt), lte(jobRuns.startedAt, r.staleBefore))
    );
  const [running] = await tx
    .select({ id: jobRuns.id, startedAt: jobRuns.startedAt })
    .from(jobRuns)
    .where(
      and(eq(jobRuns.job, r.job), isNull(jobRuns.finishedAt), gt(jobRuns.startedAt, r.staleBefore))
    )
    .orderBy(desc(jobRuns.startedAt))
    .limit(1);
  if (running) {
    const [skipped] = await tx
      .insert(jobRuns)
      .values({
        job: r.job,
        startedAt: r.now,
        finishedAt: r.now,
        ok: true,
        result: { skipped: "already_running", runningId: running.id },
      })
      .returning({ id: jobRuns.id });
    return {
      claimed: false,
      id: skipped.id,
      runningId: running.id,
      runningSince: running.startedAt,
    };
  }
  const [row] = await tx
    .insert(jobRuns)
    .values({ job: r.job, startedAt: r.now })
    .returning({ id: jobRuns.id });
  return { claimed: true, id: row.id };
}

/** The steps done so far, saved after each one, so a run that dies shows how far it got. */
export async function saveJobRunProgress(tx: Tx, id: string, result: unknown): Promise<void> {
  await tx
    .update(jobRuns)
    .set({ result })
    .where(and(eq(jobRuns.id, id), isNull(jobRuns.finishedAt)));
}

/** Closes the run with how it went. A run is finished once. */
export async function finishJobRun(
  tx: Tx,
  id: string,
  r: { ok: boolean; result: unknown; error: string | null; finishedAt: Date }
): Promise<void> {
  await tx
    .update(jobRuns)
    .set({ ok: r.ok, result: r.result, error: r.error, finishedAt: r.finishedAt })
    .where(and(eq(jobRuns.id, id), isNull(jobRuns.finishedAt)));
}
