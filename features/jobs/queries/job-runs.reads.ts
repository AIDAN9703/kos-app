import { desc, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { jobRuns } from "@/database/schema";

export interface JobRunRow {
  id: string;
  job: string;
  startedAt: Date;
  /** Null while the run is still going (or until it's found to have died). */
  finishedAt: Date | null;
  /** True when every step ran and reported ok. */
  ok: boolean | null;
  /** The failed steps' errors, joined ("step: message; …"). */
  error: string | null;
  /** { steps: { <step>: { ok, counts } | { error } }, durationsMs } (runJob). */
  result: unknown;
}

/**
 * Each job's latest run, one row per job that has run. A run recorded as
 * skipped (another run of the job was still going) did nothing, so it's
 * passed over for the run before it.
 */
export async function latestJobRuns(q: Queryable): Promise<JobRunRow[]> {
  return q
    .selectDistinctOn([jobRuns.job], {
      id: jobRuns.id,
      job: jobRuns.job,
      startedAt: jobRuns.startedAt,
      finishedAt: jobRuns.finishedAt,
      ok: jobRuns.ok,
      error: jobRuns.error,
      result: jobRuns.result,
    })
    .from(jobRuns)
    .where(sql`(${jobRuns.result} ->> 'skipped') is null`)
    .orderBy(jobRuns.job, desc(jobRuns.startedAt), desc(jobRuns.id));
}
