import type { Job } from "@/features/profiles/end-job.validation";
import { setJobStatus } from "@/features/profiles/queries/profiles.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { UserFacingError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getTripBoats, listUpcomingJobBoats } from "../queries/trip-boats.reads";
import {
  lockCaptain,
  lockCrewMember,
  lockTripBoats,
  replaceCrew,
} from "../queries/trip-boats.writes";
import { lockTrip } from "../queries/trips.writes";
import type { TripBoatRow } from "../trip.types";
import { takeCaptainOff } from "./assign-captain";
import { requireStaff, tripEvent } from "./trip-helpers";

/**
 * Stop being a captain or crew, the part inside one transaction: takes the
 * person off every trip boat they work as `job` that hasn't started on an
 * open trip (listUpcomingJobBoats), and sets their profile INACTIVE, keeping
 * the license and notes so Make a captain or Make crew can bring them back.
 * A captain is taken off as staff would by hand (takeCaptainOff: told after
 * commit, and the boat needs a captain); crew leave the boat's crew list,
 * logged as setCrew logs it. The door then removes the role (Better Auth,
 * outside this transaction) and logs that. Needs trip:confirm, like
 * assigning them.
 *
 * Lock order: the trips in id order, each with its boats, then the
 * person's advisory lock, a captain's or a crew member's (ARCHITECTURE 4).
 * The boats are read again under the locks and those are the ones changed:
 * an assignCaptain or setCrew that got there first has committed by then,
 * and one after sees the profile INACTIVE. A boat on a trip this didn't lock
 * (put on it a moment ago) fails the save, to be tried again. Returns the
 * numbers of the trips they came off, in order.
 */
export const takeOffUpcoming: UseCase<{ userId: string; job: Job }, { trips: number[] }> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["confirm"] });
  const listed = await listUpcomingJobBoats(ctx.tx, input.userId, input.job, ctx.now);
  const tripIds = [...new Set(listed.map((b) => b.tripId))].sort();
  const locked = new Map<string, TripBoatRow[]>();
  for (const tripId of tripIds) {
    await lockTrip(ctx.tx, tripId);
    locked.set(tripId, await lockTripBoats(ctx.tx, tripId));
  }
  if (input.job === "captain") await lockCaptain(ctx.tx, input.userId);
  else await lockCrewMember(ctx.tx, input.userId);

  const upcoming = await listUpcomingJobBoats(ctx.tx, input.userId, input.job, ctx.now);
  if (upcoming.some((b) => !locked.has(b.tripId))) {
    throw new UserFacingError("They were just put on another trip: try again.", 409);
  }

  const trips = new Map<string, number>();
  for (const row of upcoming) {
    const boat = locked.get(row.tripId)?.find((b) => b.id === row.tripBoatId);
    if (!boat) continue;
    if (input.job === "captain") {
      await takeCaptainOff(ctx, { id: row.tripId }, boat);
    } else {
      const before =
        (await getTripBoats(ctx.tx, row.tripId)).find((b) => b.id === boat.id)?.crew ?? [];
      const crew = before.filter((c) => c.userId !== input.userId);
      await replaceCrew(ctx.tx, boat.id, crew);
      await tripEvent(ctx, row.tripId, {
        tripBoatId: boat.id,
        type: EVENT_TYPES.CREW_CHANGED,
        summary: crew.length === 0 ? "Crew cleared" : `Crew: ${crew.length} on board`,
        before: { crew: before },
        after: { crew },
      });
    }
    trips.set(row.tripId, row.tripNumber);
  }

  await setJobStatus(ctx.tx, input.userId, input.job, "INACTIVE");
  return { trips: [...trips.values()].sort((a, b) => a - b) };
};
