import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import type { JobResult } from "@/features/jobs/job.types";
import { cronActor } from "@/shared/lib/auth/actor";
import { runUseCase, type UseCase } from "@/shared/lib/use-case";
import { tripsNeedingWork } from "../queries/trips.reads";
import { confirmIfReady } from "./trip-helpers";

const confirmOne: UseCase<{ tripId: string }, boolean> = (ctx, { tripId }) =>
  confirmIfReady(ctx, tripId);

/**
 * Job confirm-ready: Reserved trips with every owner's OK and a captain on every boat. The step
 * that filled the last gap confirms a trip by itself (confirmIfReady); one held back by its
 * captain being on another trip at the time is confirmed here, once that trip has another captain,
 * moved or was cancelled. One still held back stays Reserved: the team was told already.
 *
 * One transaction per trip: confirming locks the trip, then its captains, and a batch that kept a
 * captain's lock while it waited for the next trip could deadlock with staff assigning them.
 */
export async function confirmReadyTripsFlow(now: Date): Promise<JobResult> {
  const work = await tripsNeedingWork(db, "confirm", now, await getPolicy(db));
  let confirmed = 0;
  let failed = 0;
  for (const { tripId } of work) {
    try {
      if (await runUseCase(confirmOne, { tripId }, cronActor("confirm-ready"), { now })) {
        confirmed += 1;
      }
    } catch (error) {
      failed += 1;
      console.error("[confirm-ready]", tripId, error);
    }
  }
  return { ok: failed === 0, counts: { confirmed, failed } };
}
