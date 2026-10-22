import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { customers, events, tripBoats, tripLines, trips } from "@/database/schema";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { listRecentActivity } from "@/features/history/queries/events.reads";
import { statementTripBoats } from "@/features/jobs/queries/jobs.reads";
import { expireStaleCheckoutsFlow } from "@/features/payments/use-cases/expire-stale-checkouts.flow";
import { handleStripeEventFlow } from "@/features/payments/use-cases/handle-stripe-event.flow";
import { startInstantBookFlow } from "@/features/payments/use-cases/start-instant-book.flow";
import {
  deskNumbers,
  needsAttention,
  outstandingBalances,
  upcomingDepartures,
} from "@/features/reports/queries/dashboard.reads";
import {
  getBoardRows,
  listCalendar,
  listGuestTrips,
  listOwnerTripBoats,
} from "@/features/trips/queries/trip-views.reads";
import { listTripIds, tripsNeedingWork } from "@/features/trips/queries/trips.reads";
import { SlotTakenError } from "@/shared/lib/errors";
import { inTransaction } from "@/shared/lib/use-case";
import {
  busyRowsOf,
  makeBoat,
  makeGuest,
  makeOwner,
  makeStaff,
  outside,
  paymentsOf,
  stripeEvent,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  tripWindow,
} from "./setup";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const WORK_KINDS: Parameters<typeof tripsNeedingWork>[1][] = [
  "complete",
  "lose",
  "not_confirmed",
  "trip_details",
  "thank_you",
  "balance",
  "requests_awaiting_reply",
];

/** The check constraint a failed write broke (pg's error, or the query error wrapping it). */
function constraintOf(error: unknown): string | undefined {
  const e = error as { constraint?: string; cause?: { constraint?: string } } | null;
  return e?.constraint ?? e?.cause?.constraint;
}

async function tripsOnBoat(boatId: string): Promise<string[]> {
  const rows = await db
    .select({ tripId: tripBoats.tripId })
    .from(tripBoats)
    .where(eq(tripBoats.boatId, boatId));
  return rows.map((r) => r.tripId);
}

/** Everything an abandoned Instant Book trip had, gone (rule 5: it leaves nothing behind). */
async function expectTripGone(tripId: string, boatId: string): Promise<void> {
  expect(await tripRow(tripId)).toBeNull();
  expect(await tripsOnBoat(boatId)).not.toContain(tripId);
  expect(await paymentsOf(tripId)).toEqual([]);
  expect(await db.select().from(tripLines).where(eq(tripLines.tripId, tripId))).toEqual([]);
  expect(await db.select().from(events).where(eq(events.tripId, tripId))).toEqual([]);
  expect((await busyRowsOf(boatId)).filter((r) => r.kind !== "TRIP")).toEqual([]);
}

/**
 * ARCHITECTURE 4.3, 4.4 and 5.2: an Instant Book checkout makes a hidden Quoted
 * trip with a CHECKOUT_HOLD and a PENDING payment. It shows in no list, its
 * hold refuses the same slot, and when the checkout expires (Stripe's event,
 * or the expire-checkouts sweeper) the trip is deleted and the slot is free.
 */
describe("Instant Book expiry", () => {
  it("deletes the hidden trip when its checkout expires, and frees the slot", async () => {
    const staff = await makeStaff();
    const first = await makeGuest();
    const second = await makeGuest();
    // An owner's boat, so the owner portal's and the statements' reads apply too.
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId, instantBook: true });
    const window = tripWindow(21);
    const booking = { boat: { boatId: boat.boatId, ...window, guestCount: 4 }, addOns: [] };
    // The desk's figures before the trip exists, read at the instant every read below uses.
    const now = new Date();
    const deskBefore = await deskNumbers(db, now, "miami");

    const started = await startInstantBookFlow({ ...booking, option: "FULL" }, first.actor);
    const trip = await tripRow(started.tripId);
    expect(trip).toMatchObject({
      stage: "QUOTED",
      bookedVia: "INSTANT_BOOK",
      hiddenUntilPaid: true,
    });
    const [payment] = await paymentsOf(started.tripId);
    expect(payment).toMatchObject({
      state: "PENDING",
      checkoutOption: "FULL",
      amountCents: TOTAL_CENTS,
    });
    expect(started.url).toBe(outside.sessions.get(payment.stripeCheckoutSessionId!)?.url);
    const [hold] = await busyRowsOf(boat.boatId);
    expect(hold.kind).toBe("CHECKOUT_HOLD");
    // The hold runs to the session's expiry plus the 5-minute grace (5.1).
    expect(hold.expiresAt!.getTime()).toBe(payment.checkoutExpiresAt!.getTime() + 5 * MINUTE_MS);

    // Hidden (risk 16): no staff list or guest list shows it, and the calendar
    // shows only that the time is busy, with no trip, ref or name.
    const listed = await listTripIds(
      db,
      { boatId: boat.boatId, page: 1, pageSize: 50 },
      { userId: staff.userId, viewAll: true }
    );
    expect(listed.ids).not.toContain(started.tripId);
    expect(listed.total).toBe(0);
    expect(await listGuestTrips(db, trip!.customerId)).toEqual([]);
    const calendar = await listCalendar(
      db,
      {
        from: new Date(window.startsAt.getTime() - DAY_MS),
        to: new Date(window.endsAt.getTime() + DAY_MS),
      },
      { boatIds: [boat.boatId] }
    );
    expect(calendar).toEqual([
      expect.objectContaining({
        kind: "HOLD",
        busyKind: "CHECKOUT_HOLD",
        tripId: null,
        tripRef: null,
        stage: null,
        label: "Checkout in progress",
      }),
    ]);

    // Nor any report, dashboard, owner or job read. The trip's own loader
    // still sees it, and would flag its checkout hold as expiring, so each
    // read below leaves it out by the hidden filter alone.
    const policy = await getPolicy(db);
    const scope = { userId: staff.userId, viewAll: true };
    const [{ id: tripBoatId }] = await tripBoatsOf(started.tripId);
    expect((await getBoardRows(db, [started.tripId], now, policy))[0]?.attention).toContain(
      "HOLD_EXPIRING"
    );
    expect((await needsAttention(db, scope, now, policy)).map((i) => i.tripId)).not.toContain(
      started.tripId
    );
    const ownEvents = new Set(
      (
        await db.select({ id: events.id }).from(events).where(eq(events.tripId, started.tripId))
      ).map((e) => e.id)
    );
    expect(ownEvents.size).toBeGreaterThan(0);
    expect((await listRecentActivity(db, 100)).filter((i) => ownEvents.has(i.id))).toEqual([]);
    // "lose" takes every Quoted trip whose start has passed, as this one's has an hour after it ends.
    for (const at of [now, new Date(window.endsAt.getTime() + HOUR_MS)]) {
      for (const kind of WORK_KINDS) {
        expect((await tripsNeedingWork(db, kind, at, policy)).map((w) => w.tripId)).not.toContain(
          started.tripId
        );
      }
    }
    // The database keeps a hidden trip Quoted (trip_hidden_instant_book), so
    // the reads of booked trips can't show it either way; they're checked all the same.
    const refused = await inTransaction((tx) =>
      tx.update(trips).set({ stage: "RESERVED" }).where(eq(trips.id, started.tripId))
    ).then(
      () => null,
      (error: unknown) => error
    );
    expect(constraintOf(refused)).toBe("trip_hidden_instant_book");
    expect((await upcomingDepartures(db, now, 30)).map((i) => i.tripId)).not.toContain(
      started.tripId
    );
    expect((await outstandingBalances(db, now)).map((b) => b.tripId)).not.toContain(started.tripId);
    expect(await deskNumbers(db, now, "miami")).toEqual(deskBefore);
    expect(await listOwnerTripBoats(db, [ownerAccountId], { role: "OWNER" })).toEqual([]);
    const statement = await statementTripBoats(db, {
      from: new Date(window.startsAt.getTime() - DAY_MS),
      to: new Date(window.endsAt.getTime() + DAY_MS),
    });
    expect(statement.map((r) => r.tripBoatId)).not.toContain(tripBoatId);

    // The hold guards the slot: a second guest is refused, and their attempt leaves nothing.
    await expect(
      startInstantBookFlow({ ...booking, option: "FULL" }, second.actor)
    ).rejects.toBeInstanceOf(SlotTakenError);
    expect(await tripsOnBoat(boat.boatId)).toEqual([started.tripId]);
    expect(await db.select().from(customers).where(eq(customers.userId, second.userId))).toEqual(
      []
    );

    // The first guest walks away: Stripe expires the session and says so.
    const sessionId = payment.stripeCheckoutSessionId!;
    outside.sessions.get(sessionId)!.status = "expired";
    await handleStripeEventFlow(
      stripeEvent("checkout.session.expired", { id: sessionId, object: "checkout.session" })
    );
    await expectTripGone(started.tripId, boat.boatId);
    expect(await busyRowsOf(boat.boatId)).toEqual([]);

    // The slot is free again. The second guest starts, then abandons a still-open session:
    // the sweeper finds it stale, expires it at Stripe, and deletes the trip.
    const again = await startInstantBookFlow({ ...booking, option: "FULL" }, second.actor);
    const [secondPayment] = await paymentsOf(again.tripId);
    const secondSession = secondPayment.stripeCheckoutSessionId!;
    expect(outside.sessions.get(secondSession)?.status).toBe("open");

    const sweptAt = new Date(secondPayment.checkoutExpiresAt!.getTime() + 16 * MINUTE_MS);
    const swept = await expireStaleCheckoutsFlow(sweptAt);
    expect(swept.counts.tripsDeleted).toBeGreaterThanOrEqual(1);
    expect(outside.sessions.get(secondSession)?.status).toBe("expired");
    expect(outside.stripeCalls).toContain(`sessions.expire ${secondSession}`);
    await expectTripGone(again.tripId, boat.boatId);
    expect(await busyRowsOf(boat.boatId)).toEqual([]);
  });
});
