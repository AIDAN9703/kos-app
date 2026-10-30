import "server-only";

import { db } from "@/database/client";
import { assertTripAccess } from "@/features/trips/trip-access";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { getTripBoat } from "@/features/trips/queries/trip-boats.reads";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { getTripTimezone } from "@/features/trips/queries/trips.reads";
import { localDate } from "@/shared/domain/local-time";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import type { CaptainChoicesVM } from "./crew.types";
import { captainChoicesSchema } from "./crew.validation";
import { captainChoices, nearWindow } from "./domain/captain-fit";
import { listAssignableCaptains, listCaptainTripsBetween } from "./queries/captains.reads";

/**
 * The captain picker's door (PORTALS 6.1 i). Staff who assign captains
 * (trip:confirm): admins on any trip, a broker on their own. Read-only:
 * assigning stays trip.data.ts's assignCaptain, which checks it all again
 * under the captain's lock.
 */

/** Who can captain this trip boat, as of now: free ones first, busy ones with the clash named. */
export async function getCaptainChoices(raw: unknown): Promise<CaptainChoicesVM> {
  await assertCan({ trip: ["confirm"] });
  const { tripBoatId } = parseOrThrow(captainChoicesSchema, raw);
  const boat = await getTripBoat(db, tripBoatId);
  if (!boat || boat.removedAt) throw new AccessDenied("That trip doesn't exist.", 404);
  await assertTripAccess(boat.tripId, "confirm");

  const timezone = (await getTripTimezone(db, boat.tripId)) ?? DEFAULT_TIMEZONE;
  const window = nearWindow(boat);
  const captains = await listAssignableCaptains(db);
  const trips = await listCaptainTripsBetween(db, window.from, window.to);
  const slot = {
    tripBoatId: boat.id,
    startsAt: boat.startsAt,
    endsAt: boat.endsAt,
    guestCount: boat.guestCount,
    timezone,
    today: localDate(new Date(), timezone),
  };
  return {
    tripBoatId: boat.id,
    when: formatBoatWhen(boat.startsAt, boat.endsAt, timezone, { zone: true, tight: true }),
    guestCount: boat.guestCount,
    choices: captainChoices(captains, slot, trips, { except: boat.captainUserId }),
  };
}
