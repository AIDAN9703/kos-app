import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { AccessDenied } from "@/shared/lib/errors";
import { trySavepoint, type UseCase } from "@/shared/lib/use-case";
import { tripsNeedingWork } from "../queries/trips.reads";
import { completeTrip } from "./complete-trip";

/**
 * Job complete-trips: RESERVED and CONFIRMED trips whose active boats have all ended (rule 6.5).
 * Each trip completes in its own savepoint, so one that fails is logged,
 * counted in `failed` (the job step then reports not ok) and left for the
 * next run. The batch is one transaction (the job runs this use
 * case as one step), so each trip's lock is held until it commits: a
 * deliberate exception to "trySavepoint in one place" (section 2), reported
 * to the lead. One transaction per trip would need the job to loop instead.
 */
export const completeEndedTrips: UseCase<
  Record<string, never>,
  { completed: number; failed: number }
> = async (ctx) => {
  if (ctx.actor.kind !== "CRON" && ctx.actor.kind !== "SYSTEM") {
    throw new AccessDenied("Only the scheduled job completes trips in bulk.", 403);
  }
  const work = await tripsNeedingWork(ctx.tx, "complete", ctx.now, await getPolicy(ctx.tx));
  let completed = 0;
  let failed = 0;
  for (const w of work) {
    const r = await trySavepoint(ctx, (sp) => completeTrip(sp, { tripId: w.tripId }));
    if (!r.ok) {
      failed += 1;
      console.error("[complete-trips]", w.tripId, r.error);
    } else if (r.value.completed) completed += 1;
  }
  return { completed, failed };
};
