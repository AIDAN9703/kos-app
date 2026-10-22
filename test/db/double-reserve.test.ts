import { describe, expect, it } from "vitest";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { runUseCase } from "@/shared/lib/use-case";
import {
  busyRowsOf,
  DEPOSIT_CENTS,
  eventsOf,
  makeBoat,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  paymentsOf,
  tripRow,
  unique,
} from "./setup";

const HOUR_MS = 3_600_000;

/**
 * ARCHITECTURE 4.2 and 5.1: two quoted trips on the same boat and time, both
 * holds lapsed, both paid at the same moment. busy_time's exclusion
 * constraint lets one claim the slot; the other gets slot_taken, keeps its
 * money and stays Quoted, flagged and alerted. Nothing is double-booked.
 */
describe("two reserves on one slot", () => {
  it("reserves one trip and reports slot_taken for the other", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const t0 = new Date();
    // A is quoted with a 1-hour hold. Two hours later it has lapsed, and B is quoted
    // for the same time (its hold takes the slot). Two hours after that, B's has too.
    const a = await makeQuotedTrip(staff.actor, boat.boatId, { holdHours: 1, now: t0 });
    const b = await makeQuotedTrip(staff.actor, boat.boatId, {
      holdHours: 1,
      now: new Date(t0.getTime() + 2 * HOUR_MS),
    });
    const before = await busyRowsOf(boat.boatId);
    expect(before.map((r) => ({ kind: r.kind, tripBoatId: r.tripBoatId }))).toEqual([
      { kind: "QUOTE_HOLD", tripBoatId: b.tripBoatId },
    ]);

    // Both guests' Zelle payments are recorded at the same moment.
    const at = new Date(t0.getTime() + 4 * HOUR_MS);
    const pay = (tripId: string) =>
      runUseCase(
        recordManualPayment,
        {
          tripId,
          amountCents: DEPOSIT_CENTS,
          method: "ZELLE",
          receivedAt: at,
          reference: "zelle-ref",
          idempotencyKey: unique("zelle"),
        },
        staff.actor,
        { now: at }
      );
    const [ra, rb] = await Promise.all([pay(a.tripId), pay(b.tripId)]);
    expect([ra.reserve, rb.reserve].sort()).toEqual(["reserved", "slot_taken"]);

    const winner = ra.reserve === "reserved" ? a : b;
    const loser = ra.reserve === "reserved" ? b : a;

    // One TRIP row on the boat, the winner's.
    const after = await busyRowsOf(boat.boatId);
    expect(after.map((r) => ({ kind: r.kind, tripBoatId: r.tripBoatId }))).toEqual([
      { kind: "TRIP", tripBoatId: winner.tripBoatId },
    ]);
    expect((await tripRow(winner.tripId))?.stage).toBe("RESERVED");

    // The loser keeps its money (real money is never refused) and stays Quoted, flagged.
    expect((await tripRow(loser.tripId))?.stage).toBe("QUOTED");
    const loserPayments = await paymentsOf(loser.tripId);
    expect(loserPayments.map((p) => ({ state: p.state, amountCents: p.amountCents }))).toEqual([
      { state: "SUCCEEDED", amountCents: DEPOSIT_CENTS },
    ]);
    expect(await eventsOf(loser.tripId, EVENT_TYPES.PAYMENT_RECORDED)).toHaveLength(1);
    const taken = await eventsOf(loser.tripId, EVENT_TYPES.SLOT_TAKEN);
    expect(taken).toHaveLength(1);
    expect(taken[0].data).toMatchObject({ via: "manual_payment", paidCents: DEPOSIT_CENTS });
    expect(await eventsOf(loser.tripId, EVENT_TYPES.STAGE_CHANGED)).toHaveLength(1); // only Requested → Quoted
    const alerts = await messagesKeyed(`team:slot_taken:${loser.tripId}:`);
    expect(alerts.map((m) => m.toAddress)).toEqual([staff.email]);
  });
});
