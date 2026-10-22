import { busyWindow } from "@/features/availability/domain/busy-window";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import type { UseCase } from "@/shared/lib/use-case";
import { listTripBoatSlots } from "../queries/busy-time.reads";
import { rewriteTripBusyWindow } from "../queries/busy-time.writes";
import { claimSlot, clearExpiredHolds } from "./busy-steps";

/**
 * Rewrites the row's times, boat and busy_until from the trip boat and its boat's turnaround,
 * keeping the kind.
 *
 * Call it after the trip boat changed (a reschedule, or a boat swap, whose
 * composite FK has already moved the row to the new boat). Expired holds on
 * the boat are cleared first. Nothing happens when the trip boat holds no
 * dates (or was removed). A 23P01 becomes SlotTakenError with the clashing
 * rows read back.
 */
export const moveTripBoatBusy: UseCase<{ tripBoatId: string }, void> = async (ctx, input) => {
  const [found] = await listTripBoatSlots(ctx.tx, { tripBoatId: input.tripBoatId });
  if (!found || found.busy === null) return;
  await lockTrip(ctx.tx, found.tripId);
  // Read again under the trip lock.
  const [slot] = await listTripBoatSlots(ctx.tx, { tripBoatId: input.tripBoatId });
  if (!slot || slot.busy === null) return;

  const cleared = await clearExpiredHolds(ctx, [slot.boatId], slot.tripId);
  if (cleared.some((h) => h.tripBoatId === slot.tripBoatId)) return; // its own hold had run out

  const window = busyWindow(slot.startsAt, slot.endsAt, slot.turnaroundMinutes);
  await claimSlot(
    ctx,
    { boatId: slot.boatId, startsAt: window.startsAt, busyUntil: window.busyUntil },
    [slot.tripBoatId],
    (tx) =>
      rewriteTripBusyWindow(tx, slot.tripBoatId, {
        boatId: slot.boatId,
        startsAt: window.startsAt,
        endsAt: window.endsAt,
        busyUntil: window.busyUntil,
      })
  );
};
