import { systemActor } from "@/shared/lib/auth/actor";
import { runUseCase, type UseCase } from "@/shared/lib/use-case";
import type { ExpiredHold } from "../queries/busy-time.writes";
import { logHoldsExpired } from "./expired-holds";

const recordHoldsExpired: UseCase<{ holds: ExpiredHold[] }, number> = (ctx, input) =>
  logHoldsExpired(ctx, input.holds);

/**
 * After commit: the trip.hold_expired events of other trips' holds that a
 * booking cleared out of its way. Each trip is logged in its own short
 * transaction, so the booking never waited on another trip's row (an event
 * insert has to share-lock its trip). Stamped at the time the hold was
 * cleared. Never throws.
 */
export async function logExpiredHoldsFlow(holds: ExpiredHold[], clearedAt: Date): Promise<void> {
  const tripIds = [...new Set(holds.map((h) => h.tripId))].sort();
  for (const tripId of tripIds) {
    try {
      await runUseCase(
        recordHoldsExpired,
        { holds: holds.filter((h) => h.tripId === tripId) },
        systemActor("hold-expired"),
        { now: clearedAt }
      );
    } catch (error) {
      // A hidden Instant Book trip may be gone already; its event went with it.
      console.error("[availability] couldn't log an expired hold", tripId, error);
    }
  }
}
