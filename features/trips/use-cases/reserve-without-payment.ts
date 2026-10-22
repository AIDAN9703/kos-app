import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import type { ReserveOutcome } from "../trip.types";
import { captainClashesOnTrip } from "./captain-checks";
import { assertOpenTrip, requireStaff, tripEvent } from "./trip-helpers";
import { reserveIfPaid } from "./reserve-if-paid";

/**
 * Needs trip:pay-later (rule 6.2). Sets pay later with its reason (a decision
 * that is logged), then reserves. A Requested trip's captains must be free at
 * its times (5.5). A trip that's already booked can still be put on pay
 * later: its balance stops being overdue.
 */
export const reserveWithoutPayment: UseCase<
  { tripId: string; reason: string },
  ReserveOutcome
> = async (ctx, input) => {
  const userId = requireStaff(ctx, { trip: ["pay-later"] });
  const reason = input.reason.trim();
  if (!reason) {
    throw new RuleError([
      { code: "PAY_LATER_REASON", message: "Say why this trip can pay later.", hard: true },
    ]);
  }
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertOpenTrip(trip);
  // Staff decide this, so a Requested trip whose captain is on another trip
  // at the time is refused (5.5); reserveIfPaid only flags it, for money.
  if (trip.stage === "REQUESTED") {
    const clashes = await captainClashesOnTrip(ctx, trip.id);
    if (clashes.length > 0) throw new RuleError(clashes.map((c) => c.violation));
  }
  await updateTrip(ctx.tx, trip.id, {
    payLaterReason: reason,
    payLaterSetAt: ctx.now,
    payLaterSetByUserId: userId,
  });
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.PAY_LATER_SET,
    summary: `Pay later: ${reason}`,
    content: reason,
    before: { payLaterReason: trip.payLaterReason },
    after: { payLaterReason: reason },
  });
  return reserveIfPaid(ctx, { tripId: trip.id, via: "pay_later" });
};
