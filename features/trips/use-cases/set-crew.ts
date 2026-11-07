import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { crewViolations } from "../domain/crew-rules";
import { getTripBoats, getWorkerFacts } from "../queries/trip-boats.reads";
import { lockCrewMember, replaceCrew } from "../queries/trip-boats.writes";
import {
  assertOnTrip,
  assertOpenTrip,
  lockTripOfBoat,
  requireStaff,
  tripEvent,
} from "./trip-helpers";

/**
 * Replaces the boat's crew: who, with an optional role (what they cost is a
 * trip cost). Needs trip:confirm, like assigning the captain.
 *
 * Each person put on must be a login with the crew role that isn't
 * deactivated, and active crew (crew-rules, SCHEMA-REVIEW 4.6), read under
 * their crew lock, after the trip's (lockCrewMember, in id order), so a Stop
 * being crew running at the same time is seen. Whoever is already on the
 * crew isn't checked again, so a role can change and anyone can come off.
 */
export const setCrew: UseCase<
  { tripBoatId: string; crew: { userId: string; role: string | null }[] },
  void
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["confirm"] });
  const ids = input.crew.map((c) => c.userId);
  if (new Set(ids).size !== ids.length) {
    throw new RuleError([
      { code: "CREW_TWICE", message: "Someone is on the crew list twice.", hard: true },
    ]);
  }
  const { trip, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  assertOpenTrip(trip);
  assertOnTrip(trip, boat);
  const before = (await getTripBoats(ctx.tx, trip.id)).find((b) => b.id === boat.id)?.crew ?? [];
  const onBoard = new Set(before.map((c) => c.userId));
  const added = ids.filter((id) => !onBoard.has(id));
  if (added.length > 0) {
    for (const id of [...added].sort()) await lockCrewMember(ctx.tx, id);
    const v = crewViolations(added, await getWorkerFacts(ctx.tx, added));
    if (v.length > 0) throw new RuleError(v);
  }
  const crew = input.crew.map((c) => ({ userId: c.userId, role: c.role?.trim() || null }));
  await replaceCrew(ctx.tx, boat.id, crew);
  await tripEvent(ctx, trip.id, {
    tripBoatId: boat.id,
    type: EVENT_TYPES.CREW_CHANGED,
    summary: crew.length === 0 ? "Crew cleared" : `Crew: ${crew.length} on board`,
    before: { crew: before },
    after: { crew },
  });
};
