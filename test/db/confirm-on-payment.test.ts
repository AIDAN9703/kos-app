import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { captainProfiles, tripBoats, users } from "@/database/schema";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { handleStripeEventFlow } from "@/features/payments/use-cases/handle-stripe-event.flow";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { captainClashTripBoatIds } from "@/features/trips/queries/trip-boats.reads";
import { assignCaptain } from "@/features/trips/use-cases/assign-captain";
import { answerForOwner } from "@/features/trips/use-cases/answer-owner";
import { confirmReadyTripsFlow } from "@/features/trips/use-cases/confirm-ready-trips.flow";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  DEPOSIT_CENTS,
  eventsOf,
  makeBoat,
  makeGuest,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  openCheckout,
  outside,
  payCheckoutSession,
  stripeEvent,
  tripBoatsOf,
  tripRow,
  unique,
} from "./setup";

const YEAR_MS = 365 * 86_400_000;

/** An active captain, licensed for the next two years, at $250 a trip. */
async function makeCaptain(): Promise<string> {
  const name = unique("captain");
  return inTransaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email: `${name}@kos.test`,
        name: `Captain ${name}`,
        role: "captain",
        emailVerified: true,
      })
      .returning({ id: users.id });
    await tx.insert(captainProfiles).values({
      userId: user.id,
      status: "ACTIVE",
      uscgLicensed: true,
      licenseExpiry: new Date(Date.now() + 2 * YEAR_MS),
      defaultTripCostCents: 25_000,
    });
    return user.id;
  });
}

/**
 * A quoted trip on an owner's boat whose owner's OK and captain staff record
 * before the guest pays: neither confirms it (it isn't Reserved yet).
 */
async function readyQuotedTrip(staff: StaffActor) {
  const { ownerAccountId } = await makeOwner();
  const boat = await makeBoat({ ownerAccountId });
  const trip = await makeQuotedTrip(staff, boat.boatId);
  const captainUserId = await makeCaptain();

  const ok = await runUseCase(
    answerForOwner,
    { tripBoatId: trip.tripBoatId, via: "PHONE", note: "Owner said yes by phone", answer: "YES" },
    staff
  );
  expect(ok).toMatchObject({ outcome: "YES", tripConfirmed: false });
  const captain = await runUseCase(
    assignCaptain,
    { tripBoatId: trip.tripBoatId, captainUserId },
    staff
  );
  expect(captain).toEqual({ tripConfirmed: false });

  expect((await tripRow(trip.tripId))?.stage).toBe("QUOTED");
  const [tripBoat] = await tripBoatsOf(trip.tripId);
  expect(tripBoat.ownerConfirmedAt).toBeInstanceOf(Date);
  expect(tripBoat.ownerAnsweredVia).toBe("PHONE");
  expect(tripBoat.captainUserId).toBe(captainUserId);
  return trip;
}

const payDeposit = (staff: StaffActor, tripId: string) =>
  runUseCase(
    recordManualPayment,
    {
      tripId,
      amountCents: DEPOSIT_CENTS,
      method: "ZELLE" as const,
      receivedAt: new Date(),
      reference: "zelle-ref",
      idempotencyKey: unique("zelle"),
    },
    staff
  );

/** The trip's moves to Reserved and Confirmed, oldest first. */
async function bookedMoves(tripId: string) {
  return (await eventsOf(tripId, EVENT_TYPES.STAGE_CHANGED))
    .map((e) => (e.after as { stage?: string } | null)?.stage)
    .filter((stage) => stage === "RESERVED" || stage === "CONFIRMED");
}

/** The guest's confirmation: its message rows, and the emails handed to the transport. */
async function confirmationsOf(tripId: string) {
  const rows = await messagesKeyed(`trip_confirmed:${tripId}:`);
  const ids = new Set(rows.map((r) => r.id));
  return { rows, emails: outside.emails.filter((e) => ids.has(e.idempotencyKey)) };
}

/**
 * Rule 6.3 and PORTALS 13 wave 0: the owner's OK and a captain recorded
 * before the guest pays used to leave the trip at Reserved, since only
 * confirming a boat, assigning a captain or dropping a boat looked again.
 * Now the payment that reserves the trip confirms it too, in the same
 * transaction, and the guest hears once.
 */
describe("the owner's OK and a captain first, then the payment", () => {
  it("is Confirmed by a Zelle deposit staff record", async () => {
    const staff = await makeStaff();
    const trip = await readyQuotedTrip(staff.actor);

    const paid = await payDeposit(staff.actor, trip.tripId);
    expect(paid.reserve).toBe("confirmed");

    const row = await tripRow(trip.tripId);
    expect(row).toMatchObject({ stage: "CONFIRMED", confirmedByUserId: staff.userId });
    expect(row?.confirmedAt).toBeInstanceOf(Date);
    expect(await bookedMoves(trip.tripId)).toEqual(["RESERVED", "CONFIRMED"]);

    const { rows, emails } = await confirmationsOf(trip.tripId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      template: "guest.trip_confirmed",
      toAddress: trip.customerEmail,
      status: "SENT",
      tripId: trip.tripId,
    });
    expect(emails).toHaveLength(1);

    // The receipt that follows doesn't promise the confirmation the guest already has.
    const receiptIds = new Set((await messagesKeyed(`receipt:${paid.paymentId}`)).map((r) => r.id));
    const receipts = outside.emails.filter((e) => receiptIds.has(e.idempotencyKey));
    expect(receipts).toHaveLength(1);
    expect(receipts[0].text).toContain("Your trip is confirmed.");
    expect(receipts[0].text).not.toContain("We're confirming your date with the boat");
  });

  it("is Confirmed by a card deposit, once, however often Stripe's answer arrives", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const trip = await readyQuotedTrip(staff.actor);
    const { sessionId } = await openCheckout(trip.tripId, guest.actor, "DEPOSIT");
    payCheckoutSession(sessionId);

    // The webhook and the guest's return land together; then the event comes twice.
    const outcomes = await Promise.all([
      fulfillCheckoutFlow(sessionId, "webhook"),
      fulfillCheckoutFlow(sessionId, "return"),
    ]);
    expect(outcomes.map((o) => o.kind).sort()).toEqual(["already", "recorded"]);
    const event = stripeEvent("checkout.session.completed", {
      id: sessionId,
      object: "checkout.session",
    });
    await handleStripeEventFlow(event);
    await handleStripeEventFlow(event);

    const row = await tripRow(trip.tripId);
    // Stripe isn't a user: nobody is credited.
    expect(row).toMatchObject({ stage: "CONFIRMED", confirmedByUserId: null });
    expect(await bookedMoves(trip.tripId)).toEqual(["RESERVED", "CONFIRMED"]);

    const { rows, emails } = await confirmationsOf(trip.tripId);
    expect(rows).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });
});

describe("a captain on two trips at the same time", () => {
  it("is confirmed by the next run once the other trip has another captain", async () => {
    const staff = await makeStaff();
    const trip = await readyQuotedTrip(staff.actor);
    const [tripBoat] = await tripBoatsOf(trip.tripId);
    // The same captain, the same hours, on another boat.
    const other = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId, {
      window: { startsAt: tripBoat.startsAt, endsAt: tripBoat.endsAt },
    });
    await db
      .update(tripBoats)
      .set({ captainUserId: tripBoat.captainUserId })
      .where(eq(tripBoats.id, other.tripBoatId));
    const paid = await payDeposit(staff.actor, trip.tripId);
    expect(paid.reserve).toBe("reserved");

    expect(await confirmReadyTripsFlow(new Date())).toMatchObject({ ok: true });
    expect((await tripRow(trip.tripId))?.stage).toBe("RESERVED");
    // The captain is all that holds it: the team hears of that, once, and the list says so.
    const told = `team:captain_clash:ready:${trip.tripBoatId}:`;
    const heard = (await messagesKeyed(told)).length;
    expect(heard).toBeGreaterThan(0);
    await confirmReadyTripsFlow(new Date());
    expect(await messagesKeyed(told)).toHaveLength(heard);
    const both = [trip.tripBoatId, other.tripBoatId];
    expect(await captainClashTripBoatIds(db, both)).toEqual(new Set(both));

    await runUseCase(
      assignCaptain,
      { tripBoatId: other.tripBoatId, captainUserId: await makeCaptain() },
      staff.actor
    );
    expect(await captainClashTripBoatIds(db, both)).toEqual(new Set());
    expect(await confirmReadyTripsFlow(new Date())).toMatchObject({ ok: true });
    expect((await tripRow(trip.tripId))?.stage).toBe("CONFIRMED");
    expect((await confirmationsOf(trip.tripId)).rows).toHaveLength(1);
  });
});
