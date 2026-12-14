import { describe, expect, it } from "vitest";
import { assignCaptain } from "@/features/trips/use-cases/assign-captain";
import { markTripLost } from "@/features/trips/use-cases/mark-trip-lost";
import { reopenTrip } from "@/features/trips/use-cases/reopen-trip";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import { setOwnerPay } from "@/features/trips/use-cases/set-owner-pay";
import { runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeCaptain,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  RATE,
  tripRow,
} from "./setup";

/**
 * trip.booked_at is the sale: the moment the trip last became Reserved from a
 * request or a quote. Finance buckets bookings on it, so it must not move
 * when a booked trip only changes between Reserved and Confirmed.
 */
describe("trip.booked_at", () => {
  it("is set on reserving, kept while booked and when lost, cleared on reopen, and set again", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    const captain = await makeCaptain();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    const row = async () => (await tripRow(trip.tripId))!;
    expect(await row()).toMatchObject({ stage: "QUOTED", bookedAt: null });

    const first = new Date();
    await runUseCase(
      reserveWithoutPayment,
      { tripId: trip.tripId, reason: "Regular guest" },
      staff.actor,
      { now: first }
    );
    expect(await row()).toMatchObject({ stage: "RESERVED", bookedAt: first });

    // Confirmed, then back to Reserved (the owner pay changed): the same sale.
    await runUseCase(
      assignCaptain,
      { tripBoatId: trip.tripBoatId, captainUserId: captain.userId },
      staff.actor
    );
    expect(await row()).toMatchObject({ stage: "CONFIRMED", bookedAt: first });
    await runUseCase(
      setOwnerPay,
      { tripBoatId: trip.tripBoatId, ownerPayCents: RATE.ownerNetCents - 5_000 },
      staff.actor
    );
    expect(await row()).toMatchObject({ stage: "RESERVED", bookedAt: first });

    // Lost keeps the day it was sold; reopening is a new start.
    await runUseCase(markTripLost, { tripId: trip.tripId, reason: "WENT_ELSEWHERE" }, staff.actor);
    expect(await row()).toMatchObject({ stage: "LOST", bookedAt: first });
    await runUseCase(reopenTrip, { tripId: trip.tripId }, staff.actor);
    expect(await row()).toMatchObject({ stage: "REQUESTED", bookedAt: null });

    const second = new Date();
    await runUseCase(
      reserveWithoutPayment,
      { tripId: trip.tripId, reason: "Came back" },
      staff.actor,
      { now: second }
    );
    expect(await row()).toMatchObject({ stage: "RESERVED", bookedAt: second });
    expect(second.getTime()).toBeGreaterThan(first.getTime());
  });
});
