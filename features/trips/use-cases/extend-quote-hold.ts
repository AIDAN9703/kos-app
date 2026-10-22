import { getTripHold } from "@/features/availability/queries/busy-time.reads";
import { holdTripDates } from "@/features/availability/use-cases/hold-trip-dates";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RuleError, StageError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTripBoats } from "../queries/trip-boats.writes";
import { lockTrip } from "../queries/trips.writes";
import { retryReserve } from "./retry-reserve";
import { holdHoursProblem, assertVisible, requireStaff, tripEvent, tripRef } from "./trip-helpers";

const HOUR_MS = 3_600_000;

/**
 * Pushes the quote hold's expiry out: it holds until `hours` from now, never
 * less than it already did. Needs trip:send, on a Quoted trip.
 *
 * An open checkout's hold keeps its kind. A hold that has lapsed is claimed
 * again, with imported calendars warning (to go ahead despite a clash, send
 * the quote again and acknowledge it); a taken slot is refused. A bank
 * payment that's clearing holds the dates with no expiry, so there's nothing
 * to extend. A trip paid while its dates were taken reserves once they're
 * held again.
 */
export const extendQuoteHold: UseCase<
  { tripId: string; hours: number },
  { expiresAt: Date }
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["send"] });
  const problem = holdHoursProblem(input.hours);
  if (problem) throw new RuleError([problem]);
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  if (trip.stage !== "QUOTED") {
    throw new StageError(trip.stage, "QUOTED", `Only a Quoted trip's hold can be extended.`);
  }
  await lockTripBoats(ctx.tx, trip.id);
  const hold = await getTripHold(ctx.tx, trip.id);
  if (hold?.kind === "PAYMENT_CLEARING") {
    throw new RuleError([
      {
        code: "PAYMENT_CLEARING",
        message: `${tripRef(trip)}'s dates are held while a bank payment clears.`,
        hard: true,
      },
    ]);
  }
  const live = hold !== null && hold.expiresAt !== null && hold.expiresAt > ctx.now;
  const wanted = new Date(ctx.now.getTime() + input.hours * HOUR_MS);
  const expiresAt = live && hold.expiresAt! > wanted ? hold.expiresAt! : wanted;
  await holdTripDates(ctx, {
    tripId: trip.id,
    kind: live && hold.kind === "CHECKOUT_HOLD" ? "CHECKOUT_HOLD" : "QUOTE_HOLD",
    expiresAt,
    imports: live ? "skip" : "warn",
  });
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.HOLD_EXTENDED,
    summary: live ? "Hold on the dates extended" : "Dates held again",
    before: { kind: hold?.kind ?? null, expiresAt: hold?.expiresAt ?? null },
    after: { expiresAt },
    data: { hours: input.hours },
  });
  // A trip paid while its dates were taken can reserve now that it holds them again.
  if (!live) await retryReserve(ctx, trip.id);
  return { expiresAt };
};
