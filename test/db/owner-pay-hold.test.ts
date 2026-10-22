import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { payoutLines } from "@/features/owner-payouts/queries/payouts.reads";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { loadPayoutHoldFacts } from "@/features/trips/queries/trip-money.reads";
import { cancelTrip } from "@/features/trips/use-cases/cancel-trip";
import { setOwnerPay } from "@/features/trips/use-cases/set-owner-pay";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { cancellationOwnerShareCents, payoutHold } from "@/shared/money";
import {
  busyRowsOf,
  DEPOSIT_CENTS,
  eventsOf,
  makeBoat,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  RATE,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  unique,
} from "./setup";

const MINUTE_MS = 60_000;

async function holdOf(tripBoatId: string) {
  const facts = (await loadPayoutHoldFacts(db, [tripBoatId])).get(tripBoatId);
  if (!facts) throw new Error(`No payout hold facts for ${tripBoatId}`);
  return payoutHold(facts);
}

async function lineOf(tripBoatId: string) {
  const [line] = await payoutLines(db, { tripBoatIds: [tripBoatId] }, new Date());
  return line;
}

/**
 * An owner's boat, quoted (owner pay from the rate's net), paid the deposit by
 * Zelle (Reserved), then cancelled. Times are pinned one minute apart.
 */
async function cancelledTrip(staff: StaffActor) {
  const { ownerAccountId } = await makeOwner();
  const boat = await makeBoat({ ownerAccountId });
  const t0 = new Date();
  const at = (minutes: number) => new Date(t0.getTime() + minutes * MINUTE_MS);
  const trip = await makeQuotedTrip(staff, boat.boatId, { now: t0 });
  const [quoted] = await tripBoatsOf(trip.tripId);
  expect(quoted).toMatchObject({ ownerAccountId, ownerPayCents: RATE.ownerNetCents });
  expect(quoted.ownerPaySetAt?.getTime()).toBe(t0.getTime());
  expect(await holdOf(trip.tripBoatId)).toBe("NOT_BOOKED");

  const paid = await runUseCase(
    recordManualPayment,
    {
      tripId: trip.tripId,
      amountCents: DEPOSIT_CENTS,
      method: "ZELLE",
      receivedAt: at(1),
      idempotencyKey: unique("zelle"),
    },
    staff,
    { now: at(1) }
  );
  expect(paid.reserve).toBe("reserved");
  expect(await holdOf(trip.tripBoatId)).toBeNull();

  await runUseCase(
    cancelTrip,
    {
      tripId: trip.tripId,
      reason: "GUEST",
      note: "Guest called off the party",
      notifyGuest: false,
    },
    staff,
    { now: at(2) }
  );
  const closed = await tripRow(trip.tripId);
  expect(closed).toMatchObject({ stage: "CANCELLED", cancelReason: "GUEST" });
  expect(closed?.closedAt?.getTime()).toBe(at(2).getTime());
  expect(await busyRowsOf(boat.boatId)).toEqual([]);
  return { trip, at };
}

/**
 * Rules 9.3 and 11.2, ARCHITECTURE section 3 "Payout hold": once a trip whose
 * owner pay was set is cancelled, the owner's pay waits on a staff decision
 * (CANCELLED_AWAITING_DECISION). Saving owner pay after the cancellation is
 * that decision, even at the same amount, and the hold lifts.
 */
describe("a cancellation, then an owner pay decision", () => {
  it("holds the owner's pay until staff decide, then lifts", async () => {
    const { actor: staff } = await makeStaff();
    const { trip, at } = await cancelledTrip(staff);

    expect(await holdOf(trip.tripBoatId)).toBe("CANCELLED_AWAITING_DECISION");
    const suggested = cancellationOwnerShareCents({
      ownerPayCents: RATE.ownerNetCents,
      totalBeforeCreditsCents: TOTAL_CENTS,
      keptCents: DEPOSIT_CENTS,
    });
    expect(suggested).toBe(35_000);
    expect(await lineOf(trip.tripBoatId)).toMatchObject({
      hold: "CANCELLED_AWAITING_DECISION",
      payable: false,
      suggestedAfterCancelCents: suggested,
    });

    // Staff take the suggestion: half the deposit was kept, so half the owner's pay.
    await runUseCase(
      setOwnerPay,
      { tripBoatId: trip.tripBoatId, ownerPayCents: suggested, note: "Kept half the deposit" },
      staff,
      { now: at(3) }
    );
    const [decided] = await tripBoatsOf(trip.tripId);
    expect(decided.ownerPayCents).toBe(suggested);
    expect(decided.ownerPaySetAt?.getTime()).toBe(at(3).getTime());
    expect(decided.ownerPaySetByUserId).toBe(staff.userId);
    expect(await holdOf(trip.tripBoatId)).toBeNull();
    expect(await lineOf(trip.tripBoatId)).toMatchObject({
      hold: null,
      suggestedAfterCancelCents: null,
      position: expect.objectContaining({ owedCents: suggested, paidCents: 0 }),
    });

    // The decision is an event with before and after (rule 13.1).
    const ownerPayEvents = await eventsOf(trip.tripId, EVENT_TYPES.OWNER_PAY_SET);
    expect(ownerPayEvents.at(-1)).toMatchObject({
      tripBoatId: trip.tripBoatId,
      actorKind: "STAFF",
      actorUserId: staff.userId,
      content: "Kept half the deposit",
      before: { ownerPayCents: RATE.ownerNetCents },
      after: { ownerPayCents: suggested, byHand: true },
    });
  });

  it("lifts the hold when staff keep the same amount", async () => {
    const { actor: staff } = await makeStaff();
    const { trip, at } = await cancelledTrip(staff);
    expect(await holdOf(trip.tripBoatId)).toBe("CANCELLED_AWAITING_DECISION");

    await runUseCase(
      setOwnerPay,
      { tripBoatId: trip.tripBoatId, ownerPayCents: RATE.ownerNetCents },
      staff,
      { now: at(3) }
    );
    const [decided] = await tripBoatsOf(trip.tripId);
    expect(decided.ownerPayCents).toBe(RATE.ownerNetCents);
    expect(await holdOf(trip.tripBoatId)).toBeNull();
    expect((await lineOf(trip.tripBoatId)).hold).toBeNull();
  });
});
