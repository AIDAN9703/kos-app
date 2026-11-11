import { captainAssignedKey } from "@/features/crew/domain/captain-sheet";
import { sendCaptainAssignedFlow } from "@/features/crew/use-cases/captain-notices.flow";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { assertNoHardViolations, RuleError, type RuleViolation } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { getCaptainFacts } from "../queries/trip-boats.reads";
import { updateTripBoat } from "../queries/trip-boats.writes";
import { getTripTimezone, getUserName } from "../queries/trips.reads";
import type { TripBoatRow, TripRow } from "../trip.types";
import { captainViolations, lockCaptains } from "./captain-checks";
import { tellCaptainOff } from "./owner-answer-steps";
import {
  assertOnTrip,
  confirmIfReady,
  assertOpenTrip,
  lockTripOfBoat,
  requireStaff,
  tripEvent,
} from "./trip-helpers";
import { DEFAULT_TIMEZONE } from "@/shared/domain/local-time";

/**
 * Under the captain's advisory lock, with the checks in 5.5. It can complete the confirmation.
 *
 * Needs trip:confirm (the team). The captain must be a login with the
 * captain role that isn't deactivated (SCHEMA-REVIEW 4.6),
 * ACTIVE, licensed through the trip's last local day (an expiry on file), and
 * on no other Quoted, Reserved or Confirmed trip at the same time: those are
 * hard. A captain whose max_passengers is below the guest count is a warning
 * to acknowledge.
 *
 * The captain cost starts at the captain's default trip cost (or stays, for
 * the same captain); setting it by hand is economics (trip:view-economics).
 * Null unassigns, and the cost goes with the captain.
 *
 * A new captain on the boat is sent the trip sheet and a calendar invite
 * after commit (captain.trip_assigned, PORTALS 10.1 row 25); the same
 * captain again (a new cost) isn't. The captain replaced or removed is told
 * they're off it (captain.trip_cancelled, "taken off"), read before the
 * change and sent after commit.
 */
export const assignCaptain: UseCase<
  {
    tripBoatId: string;
    captainUserId: string | null;
    costCents?: number | null;
    acknowledgeWarnings?: boolean;
  },
  { tripConfirmed: boolean }
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["confirm"] });
  if (input.costCents !== undefined) {
    requireActorCan(
      ctx.actor,
      { trip: ["view-economics"] },
      "Only an admin can set a captain's cost."
    );
    if (
      input.costCents !== null &&
      (!Number.isSafeInteger(input.costCents) || input.costCents < 0)
    ) {
      throw new RuleError([
        {
          code: "CAPTAIN_COST",
          message: "A captain's cost is whole cents, 0 or more.",
          hard: true,
        },
      ]);
    }
  }
  const { trip, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  assertOpenTrip(trip);
  assertOnTrip(trip, boat);
  const before = { captainUserId: boat.captainUserId, captainCostCents: boat.captainCostCents };

  if (input.captainUserId === null) {
    if (boat.captainUserId === null) return { tripConfirmed: false };
    await takeCaptainOff(ctx, trip, boat);
    return { tripConfirmed: false };
  }

  const captainUserId = input.captainUserId;
  await lockCaptains(ctx, [captainUserId]);
  const facts = await getCaptainFacts(ctx.tx, captainUserId);
  const name = (await getUserName(ctx.tx, captainUserId)) ?? "The captain";
  const timezone = (await getTripTimezone(ctx.tx, trip.id)) ?? DEFAULT_TIMEZONE;
  const v: RuleViolation[] = await captainViolations(
    ctx,
    captainUserId,
    {
      tripBoatId: boat.id,
      startsAt: boat.startsAt,
      endsAt: boat.endsAt,
      guestCount: boat.guestCount,
    },
    { timezone, checks: "all" }
  );
  assertNoHardViolations(v, input.acknowledgeWarnings ?? false);

  const costCents =
    input.costCents !== undefined
      ? input.costCents
      : boat.captainUserId === captainUserId
        ? boat.captainCostCents
        : (facts?.defaultTripCostCents ?? null);
  if (boat.captainUserId !== null && boat.captainUserId !== captainUserId) {
    await tellCaptainOff(ctx, boat.id, "TAKEN_OFF");
  }
  await updateTripBoat(ctx.tx, boat.id, { captainUserId, captainCostCents: costCents });
  await tripEvent(ctx, trip.id, {
    tripBoatId: boat.id,
    subjectUserId: captainUserId,
    type: EVENT_TYPES.CAPTAIN_ASSIGNED,
    // No cost in the summary: brokers read the timeline, and captain cost is economics.
    summary: `Captain: ${name}`,
    before,
    after: { captainUserId, captainCostCents: costCents },
    data: { warnings: v.map((x) => x.code) },
  });
  if (before.captainUserId !== captainUserId) {
    const notice = {
      tripBoatId: boat.id,
      captainUserId,
      dedupeKey: captainAssignedKey(boat.id, captainUserId, ctx.now),
      issuedAt: ctx.now.toISOString(),
    };
    ctx.after(() => sendCaptainAssignedFlow(notice));
  }
  return { tripConfirmed: await confirmIfReady(ctx, trip.id) };
};

/**
 * Takes the boat's captain off, with its trip and boats locked (the caller's
 * job): they're told they're off it after commit (captain.trip_cancelled,
 * "taken off"), the captain and their cost are cleared, and the trip logs
 * "Captain removed". The boat then needs a captain; a Confirmed trip stays
 * Confirmed. Also how Stop being a captain takes them off their trips
 * (takeOffUpcoming).
 */
export async function takeCaptainOff(
  ctx: Ctx,
  trip: Pick<TripRow, "id">,
  boat: Pick<TripBoatRow, "id" | "captainUserId" | "captainCostCents">
): Promise<void> {
  await tellCaptainOff(ctx, boat.id, "TAKEN_OFF");
  await updateTripBoat(ctx.tx, boat.id, { captainUserId: null, captainCostCents: null });
  await tripEvent(ctx, trip.id, {
    tripBoatId: boat.id,
    type: EVENT_TYPES.CAPTAIN_ASSIGNED,
    summary: "Captain removed",
    before: { captainUserId: boat.captainUserId, captainCostCents: boat.captainCostCents },
    after: { captainUserId: null, captainCostCents: null },
  });
}
