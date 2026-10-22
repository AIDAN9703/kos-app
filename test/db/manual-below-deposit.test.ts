import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { loadOneTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { localDate } from "@/shared/domain/local-time";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { tripMoney } from "@/shared/money";
import {
  busyRowsOf,
  DEPOSIT_CENTS,
  eventsOf,
  makeBoat,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  paymentsOf,
  TOTAL_CENTS,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

const DAY_MS = 86_400_000;

function zelle(
  staff: StaffActor,
  tripId: string,
  amountCents: number,
  o: { receivedAt?: Date; idempotencyKey?: string } = {}
) {
  return runUseCase(
    recordManualPayment,
    {
      tripId,
      amountCents,
      method: "ZELLE",
      receivedAt: o.receivedAt ?? new Date(),
      reference: "zelle-ref",
      idempotencyKey: o.idempotencyKey ?? unique("zelle"),
    },
    staff
  );
}

/** The trip's money as the trip page shows it today (the fixture boats are in Miami). */
async function moneyToday(tripId: string) {
  const facts = await loadOneTripMoneyFacts(db, tripId);
  if (!facts) throw new Error(`No money facts for ${tripId}`);
  return tripMoney(facts, localDate(new Date(), "America/New_York"));
}

/**
 * ARCHITECTURE 4.5 and rule 8.1: a staff-recorded payment below what's needed
 * to reserve is recorded (with its event and receipt) but doesn't reserve;
 * the quote hold stays. The deposit reserves before the due date; from the
 * due date only the total does, judged today, whatever date staff type in.
 */
describe("a manual payment below the deposit", () => {
  it("is recorded but doesn't reserve, until the deposit is reached", async () => {
    const { actor: staff } = await makeStaff();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff, boat.boatId, { window: tripWindow(30) });
    expect((await moneyToday(trip.tripId)).requiredToReserveCents).toBe(DEPOSIT_CENTS);

    const key = unique("zelle");
    const first = await zelle(staff, trip.tripId, 20_000, { idempotencyKey: key });
    expect(first.reserve).toBe("not_enough");
    expect((await tripRow(trip.tripId))?.stage).toBe("QUOTED");
    expect((await busyRowsOf(boat.boatId)).map((r) => r.kind)).toEqual(["QUOTE_HOLD"]);
    expect(await moneyToday(trip.tripId)).toMatchObject({
      paidCents: 20_000,
      balanceCents: TOTAL_CENTS - 20_000,
      status: "PARTLY_PAID",
    });

    // The money is recorded, logged and receipted, and the guest is invited (no account).
    const [payment] = await paymentsOf(trip.tripId);
    expect(payment).toMatchObject({
      id: first.paymentId,
      state: "SUCCEEDED",
      method: "ZELLE",
      amountCents: 20_000,
      idempotencyKey: key,
    });
    const recorded = await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECORDED);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].data).toMatchObject({ paymentId: first.paymentId });
    expect(await messagesKeyed(`receipt:${first.paymentId}`)).toHaveLength(1);
    const customerId = (await tripRow(trip.tripId))!.customerId;
    expect(await messagesKeyed(`account_invite:${customerId}`)).toHaveLength(1);

    // A double click (same idempotency key) records nothing new.
    const again = await zelle(staff, trip.tripId, 20_000, { idempotencyKey: key });
    expect(again).toEqual({ paymentId: first.paymentId, reserve: "unchanged" });
    expect(await paymentsOf(trip.tripId)).toHaveLength(1);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECORDED)).toHaveLength(1);

    // The rest of the deposit reserves it.
    const second = await zelle(staff, trip.tripId, DEPOSIT_CENTS - 20_000);
    expect(second.reserve).toBe("reserved");
    expect((await tripRow(trip.tripId))?.stage).toBe("RESERVED");
    expect((await busyRowsOf(boat.boatId)).map((r) => r.kind)).toEqual(["TRIP"]);
    expect((await moneyToday(trip.tripId)).status).toBe("DEPOSIT_PAID");
  });

  it("needs the full total once the balance is due, even when backdated", async () => {
    const { actor: staff } = await makeStaff();
    const boat = await makeBoat();
    // Three days out: inside TERMS.balanceDueDays (7, pinned), so the balance is due today.
    const trip = await makeQuotedTrip(staff, boat.boatId, { window: tripWindow(3) });
    expect((await moneyToday(trip.tripId)).requiredToReserveCents).toBe(TOTAL_CENTS);

    // A deposit-sized payment typed in as received ten days ago: still not enough.
    const backdated = await zelle(staff, trip.tripId, DEPOSIT_CENTS, {
      receivedAt: new Date(Date.now() - 10 * DAY_MS),
    });
    expect(backdated.reserve).toBe("not_enough");
    expect((await tripRow(trip.tripId))?.stage).toBe("QUOTED");
    expect((await busyRowsOf(boat.boatId)).map((r) => r.kind)).toEqual(["QUOTE_HOLD"]);

    const rest = await zelle(staff, trip.tripId, TOTAL_CENTS - DEPOSIT_CENTS);
    expect(rest.reserve).toBe("reserved");
    expect((await moneyToday(trip.tripId)).status).toBe("PAID");
  });
});
