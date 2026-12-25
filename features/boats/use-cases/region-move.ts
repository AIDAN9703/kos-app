import { formatInTimeZone } from "date-fns-tz";
import type { Queryable } from "@/database/client";
import { logEvent } from "@/features/history/log";
import { timezoneWords } from "@/features/settings/domain/regions";
import { getRegionStates, getRegionTimezone } from "@/features/settings/queries/regions.reads";
import { updateTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { DEFAULT_TIMEZONE, endOfLocalDay, localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { RegionId } from "@/shared/domain/values";
import { sameClock } from "@/shared/domain/zone";
import { ConflictError, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { blocksAhead, openTripsOn, type OpenTripOnBoat } from "../queries/boat-busy.reads";
import type { LockedBoat } from "../queries/boat-rates.writes";

/**
 * A boat's move to another region, for updateBoatBookingSettings. A trip's
 * boats are in one region (rule 7.2) and its times are on that region's
 * clock, so the boat's open trips go with it. Nothing is ever re-timed: a
 * move that would change the hour of a trip or a block is refused, and says
 * what to sort out first.
 */

/** Where the boat is going. No region reads as the default clock (boatTimezoneSql). */
export interface MoveTo {
  regionId: RegionId | null;
  name: string;
  timezone: string;
}

export interface RegionMove {
  to: MoveTo;
  /** The boat's clock until now. */
  from: string;
  /** The open trips that take the new region too, each once. */
  trips: { tripId: string; regionId: RegionId | null }[];
}

const MAX_NAMED = 6;

/** "KOS-1042, KOS-1050", each once; past six, "and 3 more". */
function named(items: readonly string[]): string {
  const once = [...new Set(items)];
  const more = once.length - MAX_NAMED;
  return `${once.slice(0, MAX_NAMED).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

const refs = (trips: readonly OpenTripOnBoat[]) =>
  trips.filter((t) => !t.hidden).map((t) => formatTripRef(t.number));

/** The trips the move touches: one already in the new region stays as it is. */
const touched = (to: MoveTo, trips: readonly OpenTripOnBoat[]) =>
  trips.filter((t) => to.regionId === null || t.regionId !== to.regionId);

/** Why the boat can't move now, with everything to sort out first, or null when it can. */
export function moveBlocker(
  boat: { name: string; timezone: string },
  to: MoveTo,
  openTrips: readonly OpenTripOnBoat[],
  blocks: readonly { startsAt: Date; endsAt: Date }[]
): string | null {
  const trips = touched(to, openTrips);
  if (to.regionId === null && trips.length > 0) {
    const open = refs(trips);
    return `${boat.name} has open trips, so it needs a region${open.length > 0 ? `: ${named(open)}` : ""}.`;
  }
  const moves = (at: { startsAt: Date; endsAt: Date }, clock: string) =>
    !sameClock(at.startsAt, clock, to.timezone) || !sameClock(at.endsAt, clock, to.timezone);

  const shared = trips.filter((t) => t.shared);
  const away = trips.filter((t) => !t.shared && moves(t, t.timezone));
  const awayBlocks = blocks.filter((b) => moves(b, boat.timezone));

  const say: string[] = [];
  if (shared.length > 0) {
    say.push(
      `${boat.name} is on a trip with another boat, and all of a trip's boats are in one region. Take ${boat.name} off first: ${named(refs(shared))}.`
    );
  }
  if (away.length > 0 || awayBlocks.length > 0) {
    say.push(
      `${to.name} is on ${timezoneWords(to.timezone)}, so times already set on ${boat.name} would change.`
    );
    const open = refs(away);
    if (open.length > 0) {
      say.push(`Close these trips or put them on another boat first: ${named(open)}.`);
    }
    if (away.some((t) => t.hidden)) {
      say.push("A guest is at checkout on it now, so try again in an hour.");
    }
    if (awayBlocks.length > 0) {
      const days = awayBlocks.map((b) => formatInTimeZone(b.startsAt, boat.timezone, "MMM d"));
      say.push(`Remove these blocks first, and add them again after the move: ${named(days)}.`);
    }
  }
  return say.length > 0 ? say.join(" ") : null;
}

const clockOf = async (q: Queryable, id: RegionId | null): Promise<string> =>
  (id !== null ? await getRegionTimezone(q, id) : null) ?? DEFAULT_TIMEZONE;

/** The region a boat is going to, by its name and clock. */
export async function moveTarget(q: Queryable, regionId: RegionId | null): Promise<MoveTo> {
  return {
    regionId,
    name:
      regionId === null
        ? "A boat with no region"
        : ((await getRegionStates(q, [regionId])).get(regionId)?.name ?? regionId),
    timezone: await clockOf(q, regionId),
  };
}

/**
 * Checks the move (InvalidFields on regionId when it can't happen) and says
 * what goes with the boat. Runs with the boat locked, and before it the trips
 * in `lockedTripIds`: one that turned up in between is a ConflictError, since
 * locking it now would be out of order. The region itself was checked before
 * (assertRegionTakesNew).
 *
 * Imported calendars never hold a move back: their events aren't KOS's, and
 * the hourly import cuts their all-day events again on the boat's new clock.
 */
export async function planRegionMove(
  ctx: Ctx,
  boat: LockedBoat,
  regionId: RegionId | null,
  lockedTripIds: ReadonlySet<string>
): Promise<RegionMove> {
  const from = await clockOf(ctx.tx, boat.regionId);
  const to = await moveTarget(ctx.tx, regionId);
  const openTrips = await openTripsOn(ctx.tx, boat.id);
  if (openTrips.some((t) => !lockedTripIds.has(t.tripId))) {
    throw new ConflictError(`${boat.name}'s trips just changed. Try again.`);
  }
  const blocks = await blocksAhead(ctx.tx, boat.id, ctx.now);
  const blocker = moveBlocker({ name: boat.name, timezone: from }, to, openTrips, blocks);
  if (blocker) throw new InvalidFields({ regionId: [blocker] }, blocker);

  const trips = new Map(touched(to, openTrips).map((t) => [t.tripId, t.regionId]));
  return { to, from, trips: [...trips].map(([tripId, was]) => ({ tripId, regionId: was })) };
}

/** Gives the boat's open trips its new region, each logged on its own timeline. */
export async function moveTripsWithBoat(
  ctx: Ctx,
  boat: { id: string; name: string },
  move: RegionMove
): Promise<void> {
  for (const trip of move.trips) {
    await updateTrip(ctx.tx, trip.tripId, { regionId: move.to.regionId });
    await logEvent(ctx, {
      tripId: trip.tripId,
      type: EVENT_TYPES.DETAILS_CHANGED,
      summary: `Region changed to ${move.to.name}, with ${boat.name}`,
      before: { regionId: trip.regionId },
      after: { regionId: move.to.regionId },
      data: { boatId: boat.id },
    });
  }
}

/**
 * A reopened trip goes to the region its boats are in now: they may have moved while it was closed,
 * and only open trips go along with a boat. Where that would change its time, the trip stays as it
 * was and staff are told what to do (the sentence it returns).
 */
export async function reopenWhereBoatsAre(
  ctx: Ctx,
  trip: { id: string; regionId: RegionId | null },
  boats: readonly {
    id: string;
    name: string;
    regionId: RegionId | null;
    startsAt: Date;
    endsAt: Date;
  }[]
): Promise<string | null> {
  const [first] = boats;
  if (!first || trip.regionId === null || first.regionId === null) return null;
  if (first.regionId === trip.regionId || boats.some((b) => b.regionId !== first.regionId))
    return null;
  const from = await clockOf(ctx.tx, trip.regionId);
  const to = await moveTarget(ctx.tx, first.regionId);
  if (boats.some((b) => ![b.startsAt, b.endsAt].every((at) => sameClock(at, from, to.timezone)))) {
    return `${first.name} is in ${to.name} now, on another clock. Swap the boat, or start a new trip.`;
  }
  await moveTripsWithBoat(ctx, first, {
    to,
    from,
    trips: [{ tripId: trip.id, regionId: trip.regionId }],
  });
  return null;
}

/**
 * Insurance ends on a calendar day, stored as the end of it on the boat's
 * clock. On a new clock it's stored again, so it still reads the same day.
 */
export function insuranceOnNewClock(expiry: Date, from: string, to: string): Date {
  return sameClock(expiry, from, to) ? expiry : endOfLocalDay(localDate(expiry, from), to);
}
