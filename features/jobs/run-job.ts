import { inTransaction } from "@/shared/lib/use-case";
import type { JobName, JobResult, JobStep } from "./job.types";
import { claimJobRun, finishJobRun, saveJobRunProgress } from "./queries/job-runs.writes";
import { JOBS } from "./registry";

export type StepOutcome = JobResult | { error: string };
export interface JobRunOutcome {
  ok: boolean;
  steps: Record<string, StepOutcome>;
  /** Set when the run did nothing because another run of the job was still going. */
  skipped?: "already_running";
}

/**
 * An unfinished run older than this died: Vercel's longest function (800 s)
 * is shorter, so it can't still be going. It is shorter than the 15-minute
 * tick, so a run that died never blocks the next one.
 */
const STALE_RUN_MS = 14 * 60_000;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function failed(outcome: StepOutcome): boolean {
  return "error" in outcome || !outcome.ok;
}

/** One step, never throwing: what it did, or why it failed. */
async function runStep(job: JobName, step: JobStep, now: Date): Promise<StepOutcome> {
  try {
    return await step.run(now);
  } catch (error) {
    console.error(`[job ${job}] step ${step.name} failed:`, error);
    return { error: message(error) };
  }
}

/** Bookkeeping on the job_run row never fails the run: the work is what matters. */
async function quietly(what: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error(`[job_run] ${what} failed:`, error);
  }
}

/**
 * Runs a job's steps in order (registry.ts), each in its own try/catch so
 * one failing never stops the others, and records the run in job_run. This
 * is the one writer of job_run: the cron door checks CRON_SECRET and calls
 * runJob, and writes no row of its own.
 * - The run is claimed first, in its own small transaction. If another run of
 *   the same job is still going, this one is recorded as skipped, does
 *   nothing and returns `skipped`: every step is safe to repeat, but two at
 *   once would only race.
 * - The steps do their own work in their own transactions, and send messages
 *   through messaging's dedupe keys.
 * - After each step the row gets the results so far; at the end it gets ok,
 *   the results, how long each step took, and the errors.
 * ok is true when every step ran and reported ok.
 */
export async function runJob(name: JobName, now: Date): Promise<JobRunOutcome> {
  const steps = JOBS[name];
  if (!steps) throw new Error(`Unknown job: ${name}`);

  const claim = await inTransaction((tx) =>
    claimJobRun(tx, { job: name, now, staleBefore: new Date(now.getTime() - STALE_RUN_MS) })
  );
  if (!claim.claimed) {
    console.warn(
      `[job ${name}] skipped: run ${claim.runningId} has been going since ${claim.runningSince.toISOString()}`
    );
    return { ok: true, steps: {}, skipped: "already_running" };
  }

  const results: Record<string, StepOutcome> = {};
  const durationsMs: Record<string, number> = {};
  for (const step of steps) {
    const started = Date.now();
    results[step.name] = await runStep(name, step, now);
    durationsMs[step.name] = Date.now() - started;
    await quietly("progress", () =>
      inTransaction((tx) => saveJobRunProgress(tx, claim.id, { steps: results, durationsMs }))
    );
  }

  const ok = Object.values(results).every((outcome) => !failed(outcome));
  const errors = Object.entries(results).flatMap(([step, outcome]) =>
    "error" in outcome ? [`${step}: ${outcome.error}`] : []
  );
  await quietly("finish", () =>
    inTransaction((tx) =>
      finishJobRun(tx, claim.id, {
        ok,
        result: { steps: results, durationsMs },
        error: errors.length > 0 ? errors.join("; ") : null,
        finishedAt: new Date(),
      })
    )
  );
  return { ok, steps: results };
}
