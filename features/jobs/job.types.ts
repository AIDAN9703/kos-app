/** The cron groups in vercel.json (ARCHITECTURE section 8). */
export type JobName = "tick" | "daily" | "calendar-sync" | "marketing-sync" | "owner-payouts";

/** What one step did. Counts are for the job_run row and the logs. */
export interface JobResult {
  ok: boolean;
  counts: Record<string, number>;
  notes?: string[];
}

/** One step of a job. Steps run in order, each in its own try/catch. */
export interface JobStep {
  name: string;
  run: (now: Date) => Promise<JobResult>;
}
