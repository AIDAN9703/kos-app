import { OPEN_STAGES } from "@/shared/domain/values";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { NO_OWNER_ANSWER } from "../domain/confirmation";
import { getTripBoats } from "../queries/trip-boats.reads";
import { updateTripBoat } from "../queries/trip-boats.writes";
import { askAfterChange } from "./owner-answer-steps";
import { assertVisible, lockTripOfBoat, moneyNow, moveStage, requireStaff } from "./trip-helpers";
import { writeOwnerPay } from "./trip-pricing";

/**
 * Stamps owner_pay_set_at (a decision, even at the same amount). After commit:
 * settleTripBoatPayoutFlow.
 *
 * Needs trip:owner-pay. It works on any trip, a cancelled one or a dropped
 * boat included: that's where the decision a payout waits on is made (rules
 * 9.3, 7.5). A house boat never has owner pay. Null clears it.
 */
export const setOwnerPay: UseCase<
  { tripBoatId: string; ownerPayCents: number | null; note?: string | null },
  void
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["owner-pay"] });
  const cents = input.ownerPayCents;
  if (cents !== null && (!Number.isSafeInteger(cents) || cents < 0)) {
    throw new RuleError([
      { code: "OWNER_PAY", message: "Owner pay is whole cents, 0 or more.", hard: true },
    ]);
  }
  const { trip, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  assertVisible(trip);
  const info = (await getTripBoats(ctx.tx, trip.id, { includeRemoved: true })).find(
    (b) => b.id === boat.id
  )!;
  if (info.ownerIsHouse && cents !== null) {
    throw new RuleError([
      {
        code: "HOUSE_OWNER_PAY",
        message: `${info.boatName} is KOS's own boat: it has no owner pay.`,
        hard: true,
      },
    ]);
  }
  await writeOwnerPay(ctx, boat, cents, {
    byHand: true,
    boatName: info.boatName,
    note: input.note?.trim() || null,
    why: "owner pay set",
  });
  // New pay on an open trip the owner was asked about or agreed to: their OK
  // is cleared and they're asked again (PORTALS 7.2.3; "Change owner pay and ask again", 7.7).
  const knew = boat.ownerAskedAt !== null || boat.ownerConfirmedAt !== null || boat.ownerDeclinedAt !== null;
  if (
    cents !== boat.ownerPayCents &&
    knew &&
    !info.ownerIsHouse &&
    boat.removedAt === null &&
    OPEN_STAGES.includes(trip.stage)
  ) {
    await updateTripBoat(ctx.tx, boat.id, NO_OWNER_ANSWER);
    if (trip.stage === "CONFIRMED") {
      const { money } = await moneyNow(ctx, trip.id);
      await moveStage(ctx, trip, "RESERVED", {
        receivedCents: money.receivedCents,
        summary: "Back to Reserved: the owner pay changed (reconfirm with the owner)",
      });
    }
    await askAfterChange(ctx, trip.id, [{ tripBoatId: boat.id, changed: "the pay changed", wasAsked: true }]);
  }
};
