import type { JobResult } from "@/features/jobs/job.types";
import { notImplemented } from "@/shared/lib/errors";

/**
 * Pushes customer consent changes to Resend (resend_synced_at IS NULL). Nothing
 * is added automatically.
 */
export async function syncCustomersToResendFlow(_limit?: number): Promise<JobResult> {
  throw notImplemented("features/marketing/resend-sync.flow.ts#syncCustomersToResendFlow");
}
