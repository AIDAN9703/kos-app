import { describe, expect, it } from "vitest";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { markTripLost } from "@/features/trips/use-cases/mark-trip-lost";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import {
  DEPOSIT_CENTS,
  eventsOf,
  makeBoat,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  openCheckout,
  payCheckoutSession,
  paymentsOf,
  TOTAL_CENTS,
  tripRow,
  unique,
} from "./setup";

const BALANCE_CENTS = TOTAL_CENTS - DEPOSIT_CENTS;

/** Record a payment, as its form sends it: the same key on "Continue anyway" and on a double click. */
function zelle(
  staff: StaffActor,
  tripId: string,
  amountCents: number,
  o: { idempotencyKey?: string; acknowledgeWarnings?: boolean } = {}
) {
  return runUseCase(
    recordManualPayment,
    {
      tripId,
      amountCents,
      method: "ZELLE",
      receivedAt: new Date(),
      idempotencyKey: o.idempotencyKey ?? unique("zelle"),
      acknowledgeWarnings: o.acknowledgeWarnings,
    },
    staff
  );
}

const amountsOf = async (tripId: string) =>
  (await paymentsOf(tripId)).map((p) => [p.method, p.state, p.amountCents]);

/**
 * What Record a payment asks before it records (KOS-1054): the form's figures
 * may be old, so an amount above what's left to pay is judged under the trip's
 * lock and asked once, with a bank payment that is still clearing. Never
 * refused: staff say "Continue anyway" and it's recorded. A Lost or Cancelled
 * trip isn't asked about the amount: its money is raised to the team instead.
 */
describe("what Record a payment asks first", () => {
  it("asks about an amount above what's left, records nothing until told to, then records it", async () => {
    const { actor: staff } = await makeStaff();
    const trip = await makeQuotedTrip(staff, (await makeBoat()).boatId);
    // A colleague recorded the deposit a moment ago; this form still shows the whole price as due.
    expect((await zelle(staff, trip.tripId, DEPOSIT_CENTS)).reserve).toBe("reserved");

    const key = unique("zelle");
    const stale = (acknowledgeWarnings: boolean) =>
      zelle(staff, trip.tripId, TOTAL_CENTS, { idempotencyKey: key, acknowledgeWarnings });

    await expect(stale(false)).rejects.toMatchObject({
      violations: [
        {
          code: "PAYMENT_OVER_BALANCE",
          hard: false,
          message: `This is ${formatCents(DEPOSIT_CENTS)} more than what's left to pay on this trip. Record it only if the guest paid that much.`,
        },
      ],
    });
    expect(await amountsOf(trip.tripId)).toEqual([["ZELLE", "SUCCEEDED", DEPOSIT_CENTS]]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECORDED)).toHaveLength(1);

    const recorded = await stale(true);
    expect(recorded.reserve).toBe("unchanged");
    expect(await amountsOf(trip.tripId)).toEqual([
      ["ZELLE", "SUCCEEDED", DEPOSIT_CENTS],
      ["ZELLE", "SUCCEEDED", TOTAL_CENTS],
    ]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECORDED)).toHaveLength(2);
  });

  it("doesn't ask about an amount up to what's left", async () => {
    const { actor: staff } = await makeStaff();
    const trip = await makeQuotedTrip(staff, (await makeBoat()).boatId);

    // Neither sends acknowledgeWarnings: a question would refuse them.
    expect((await zelle(staff, trip.tripId, DEPOSIT_CENTS)).reserve).toBe("reserved");
    // The balance to the cent: exactly what's left is not above it.
    await zelle(staff, trip.tripId, BALANCE_CENTS);
    expect(await amountsOf(trip.tripId)).toEqual([
      ["ZELLE", "SUCCEEDED", DEPOSIT_CENTS],
      ["ZELLE", "SUCCEEDED", BALANCE_CENTS],
    ]);
    expect((await tripRow(trip.tripId))?.stage).toBe("RESERVED");
  });

  it("doesn't ask a retry of a payment it already recorded", async () => {
    const { actor: staff } = await makeStaff();
    const trip = await makeQuotedTrip(staff, (await makeBoat()).boatId);
    const key = unique("zelle");

    const first = await zelle(staff, trip.tripId, TOTAL_CENTS, { idempotencyKey: key });
    expect(first.reserve).toBe("reserved");
    // The double click arrives with nothing left to pay: it's the same payment, not money over it.
    const again = await zelle(staff, trip.tripId, TOTAL_CENTS, { idempotencyKey: key });
    expect(again).toEqual({ paymentId: first.paymentId, reserve: "unchanged" });
    expect(await amountsOf(trip.tripId)).toEqual([["ZELLE", "SUCCEEDED", TOTAL_CENTS]]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECORDED)).toHaveLength(1);
  });

  it("doesn't ask about an amount above what's left on a closed trip: it's recorded and raised", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    await runUseCase(markTripLost, { tripId: trip.tripId, reason: "PRICE" }, staff.actor);

    // A Lost trip has nothing left to pay, so any money is above it. No acknowledgeWarnings:
    // a question would refuse it.
    const recorded = await zelle(staff.actor, trip.tripId, TOTAL_CENTS);
    expect(recorded.reserve).toBe("not_open");
    expect(await amountsOf(trip.tripId)).toEqual([["ZELLE", "SUCCEEDED", TOTAL_CENTS]]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECORDED)).toHaveLength(1);
    expect((await tripRow(trip.tripId))?.stage).toBe("LOST");

    // Raised instead: on the trip's history, and to the team (the trip's staff owner).
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_ON_CLOSED_TRIP)).toHaveLength(1);
    const alerts = await messagesKeyed(`team:payment_on_closed_trip:${recorded.paymentId}:`);
    expect(alerts.map((m) => m.toAddress)).toEqual([staff.email]);
  });

  it("asks both at once when a bank payment is clearing and the amount is above what's left", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    const { sessionId } = await openCheckout(trip.tripId, guest.actor, "DEPOSIT");
    payCheckoutSession(sessionId, { bankDebit: "clearing" });
    await fulfillCheckoutFlow(sessionId, "webhook");

    // Clearing isn't paid yet, so the whole price is still what's left.
    const over = 2_500;
    const key = unique("zelle");
    const both = (acknowledgeWarnings: boolean) =>
      zelle(staff.actor, trip.tripId, TOTAL_CENTS + over, {
        idempotencyKey: key,
        acknowledgeWarnings,
      });

    await expect(both(false)).rejects.toMatchObject({
      violations: [
        {
          code: "PAYMENT_CLEARING",
          hard: false,
          message: expect.stringContaining(
            `A bank payment of ${formatCents(DEPOSIT_CENTS)} is still clearing on this trip`
          ),
        },
        {
          code: "PAYMENT_OVER_BALANCE",
          hard: false,
          message: expect.stringContaining(
            `This is ${formatCents(over)} more than what's left to pay on this trip`
          ),
        },
      ],
    });
    expect(await amountsOf(trip.tripId)).toEqual([["BANK_DEBIT", "PROCESSING", DEPOSIT_CENTS]]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECORDED)).toEqual([]);

    // One "Continue anyway" answers both.
    await both(true);
    expect(await amountsOf(trip.tripId)).toEqual([
      ["BANK_DEBIT", "PROCESSING", DEPOSIT_CENTS],
      ["ZELLE", "SUCCEEDED", TOTAL_CENTS + over],
    ]);
  });
});
