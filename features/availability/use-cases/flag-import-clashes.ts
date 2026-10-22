import { logEvent } from "@/features/history/log";
import { alertTeam, type TeamAlert } from "@/features/messaging/alerts";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { UseCase } from "@/shared/lib/use-case";
import {
  importClashKey,
  newImportClashesForBoat,
  type TripImportClash,
} from "../queries/imported-events.reads";
import { formatLocalRange } from "./busy-steps";

/**
 * After each sync (and in the hourly job): every imported event that overlaps
 * one of the boat's open trip boats and isn't flagged yet gets a
 * trip.import_clash event and one team alert, after commit. Nothing is moved
 * or refused (rule 10.4). Once per (event uid, start, trip boat): an event
 * with that uid and start on the trip boat marks it flagged, and the alert's
 * dedupe key sends it once.
 *
 * Every writer of those events holds the trip's lock (holdTripDates for a
 * payment landing or a clash staff accept, and this), so this locks the
 * clashing trips first, in id order (lock order 1), then reads again: a run
 * or a payment that flagged a clash while it waited has it counted. A clash
 * that appears on another trip in between is left for the next run. Not a
 * per-boat advisory lock: taken before the trip lock, it would deadlock with
 * a payment holding the trip, since an event insert share-locks its trip.
 */
export const flagImportClashes: UseCase<{ boatId: string }, { flagged: number }> = async (
  ctx,
  input
) => {
  const candidates = await newImportClashesForBoat(ctx.tx, input.boatId, ctx.now);
  if (candidates.length === 0) return { flagged: 0 };
  const tripIds = [...new Set(candidates.map((c) => c.tripId))].sort();
  for (const tripId of tripIds) await lockTrip(ctx.tx, tripId);
  const locked = new Set(tripIds);
  const clashes = (await newImportClashesForBoat(ctx.tx, input.boatId, ctx.now)).filter((c) =>
    locked.has(c.tripId)
  );
  for (const c of clashes) {
    const what = c.summary ? `"${c.summary}"` : "an event";
    await logEvent(ctx, {
      tripId: c.tripId,
      tripBoatId: c.tripBoatId,
      boatId: c.boatId,
      type: EVENT_TYPES.IMPORT_CLASH,
      summary: `${c.boatName}'s imported calendar has ${what} at this trip's time.`,
      data: {
        uid: c.uid,
        summary: c.summary,
        startsAt: c.startsAt.toISOString(),
        endsAt: c.endsAt.toISOString(),
      },
    });
    const alert = importClashAlert(c);
    ctx.after(() => alertTeam(alert));
  }
  return { flagged: clashes.length };
};

function importClashAlert(c: TripImportClash): TeamAlert {
  return {
    kind: "import_clash",
    subject: `${c.tripRef}: ${c.boatName} clashes with its imported calendar`,
    heading: "An imported calendar event overlaps a trip",
    lines: [
      { label: "Trip", value: c.tripRef },
      { label: "Boat", value: c.boatName },
      { label: "Imported event", value: c.summary ?? "Busy" },
      { label: "Its time", value: formatLocalRange(c.startsAt, c.endsAt, c.timezone) },
    ],
    note: "Nothing was changed or cancelled. Check with the owner which one stands.",
    link: `/admin/trips/${c.tripId}`,
    tripId: c.tripId,
    dedupeKey: `team:import_clash:${importClashKey(c)}:${c.tripBoatId}`,
  };
}
