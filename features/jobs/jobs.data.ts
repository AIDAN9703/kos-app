import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { AccessDenied } from "@/shared/lib/errors";
import type { JobName } from "./job.types";
import { JOBS } from "./registry";
import { runJob, type JobRunOutcome } from "./run-job";

/** The jobs vercel.json schedules: exactly the registry's names. */
const jobNameSchema = z.enum(Object.keys(JOBS) as [JobName, ...JobName[]]);

/** Compares two strings in constant time, whatever their lengths. */
function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. Without the secret
 * configured, a production build refuses to run anything; a local one runs
 * jobs unasked, so they can be tried by hand.
 */
function assertCronCaller(authorization: string | null): void {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") throw new Error("CRON_SECRET is not configured");
    return;
  }
  if (!authorization || !sameSecret(authorization, `Bearer ${secret}`)) {
    throw new AccessDenied("Unauthorized", 401);
  }
}

/**
 * app/api/cron/[job] (ARCHITECTURE 8): checks CRON_SECRET, then runJob(name,
 * now). runJob writes the job's job_run rows, so this door writes nothing of
 * its own. The caller is checked before the name, so a stranger learns
 * nothing about which jobs exist.
 * - Unknown job: 404.
 * - Another run of the job still going: `skipped`, ok, nothing done.
 * - A step that failed: ok is false, and its error is in `steps`.
 */
export async function runScheduledJob(
  name: string,
  authorization: string | null
): Promise<JobRunOutcome> {
  assertCronCaller(authorization);
  const job = jobNameSchema.safeParse(name);
  if (!job.success) throw new AccessDenied("There's no job by that name.", 404);
  return runJob(job.data, new Date());
}
