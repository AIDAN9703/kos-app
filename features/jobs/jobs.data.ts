import "server-only";

import { notImplemented } from "@/shared/lib/errors";
import type { JobResult } from "./job.types";

/** app/api/cron/[job]: checks CRON_SECRET, then runJob(name, now). */
export async function runScheduledJob(
  _name: string,
  _authorization: string | null
): Promise<{ ok: boolean; steps: Record<string, JobResult | { error: string }> }> {
  throw notImplemented("features/jobs/jobs.data.ts#runScheduledJob");
}
