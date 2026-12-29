import { asc, eq, inArray, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { events, tripBoats, tripFigures, trips } from "@/database/schema";
import { updateBoatBookingSettings } from "@/features/boats/use-cases/update-boat-booking-settings";
import {
  behindTripIds,
  figuresBehind,
  tripIdsAfter,
} from "@/features/money/queries/trip-figures.reads";
import * as figuresWrites from "@/features/money/queries/trip-figures.writes";
import {
  auditTripFiguresFlow,
  catchUpTripFiguresFlow,
} from "@/features/money/use-cases/refresh-trip-figures.flow";
import { correctPayment } from "@/features/payments/use-cases/correct-payment";
import { enrichStripePayment } from "@/features/payments/use-cases/enrich-stripe-payment";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { markRefundSent } from "@/features/payments/use-cases/mark-refund-sent";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { refundPaymentFlow } from "@/features/payments/use-cases/refund-payment.flow";
import { startInstantBookFlow } from "@/features/payments/use-cases/start-instant-book.flow";
import { syncDispute } from "@/features/payments/use-cases/sync-dispute";
import { loadTripMoneyInputs } from "@/features/trips/queries/trip-money.reads";
import {
  lockTrip,
  lockTripsForRefresh,
  markFiguresStaleForBoat,
} from "@/features/trips/queries/trips.writes";
import { addTripBoat } from "@/features/trips/use-cases/add-trip-boat";
import { addTripNote } from "@/features/trips/use-cases/add-trip-note";
import { cancelAndRefundFlow } from "@/features/trips/use-cases/cancel-and-refund.flow";
import { completeTrip } from "@/features/trips/use-cases/complete-trip";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { deleteAbandonedInstantBook } from "@/features/trips/use-cases/delete-abandoned-instant-book";
import { dropTripBoat } from "@/features/trips/use-cases/drop-trip-boat";
import { markTripLost } from "@/features/trips/use-cases/mark-trip-lost";
import { priceTrip } from "@/features/trips/use-cases/price-trip";
import { reopenTrip } from "@/features/trips/use-cases/reopen-trip";
import { setOwnerPay } from "@/features/trips/use-cases/set-owner-pay";
import { setTripCosts } from "@/features/trips/use-cases/set-trip-costs";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { STRIPE_ACTOR, type StaffActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase, trySavepoint, type UseCase } from "@/shared/lib/use-case";
import { figuresFor, FIGURES_VERSION } from "@/shared/money";
import {
  assignToBroker,
  DEPOSIT_CENTS,
  makeBoat,
  makeBroker,
  makeGuest,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  openCheckout,
  payCheckoutSession,
  payInFull,
  paymentsOf,
  refigure,
  TICKED,
  TOTAL_CENTS,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/** The fixture boats are in Miami. */
const ZONE = "America/New_York";
const HOUR_MS = 3_600_000;

async function storedFigures(tripId: string) {
  const [row] = await db.select().from(tripFigures).where(eq(tripFigures.tripId, tripId));
  return row ?? null;
}

async function freshFigures(tripId: string) {
  const { facts, timezone } = (await loadTripMoneyInputs(db, [tripId])).get(tripId)!;
  return figuresFor(facts, timezone);
}

/** The trip's stored row equals a fresh working-out at this build's rules, and it isn't stamped. */
async function expectCurrent(tripId: string) {
  const stored = await storedFigures(tripId);
  expect(stored).toMatchObject({ rulesVersion: FIGURES_VERSION, ...(await freshFigures(tripId)) });
  expect((await tripRow(tripId))!.figuresStaleAt).toBeNull();
  return stored!;
}

/** Locks the trip in a transaction with no drain, as nothing in the app does: it stays stamped. */
async function leaveBehind(tripId: string): Promise<void> {
  await inTransaction((tx) => lockTrip(tx, tripId));
  expect((await tripRow(tripId))!.figuresStaleAt).not.toBeNull();
}

/** A promise and the call that settles it: one transaction waits on another's word. */
function signal() {
  let send!: () => void;
  const sent = new Promise<void>((resolve) => (send = resolve));
  return { send, sent };
}

const zelle = (
  staff: StaffActor,
  tripId: string,
  amountCents: number,
  acknowledgeWarnings = false
) =>
  runUseCase(
    recordManualPayment,
    {
      tripId,
      amountCents,
      method: "ZELLE",
      receivedAt: new Date(),
      reference: unique("zelle"),
      idempotencyKey: unique("pay"),
      acknowledgeWarnings,
    },
    staff
  );

const founder = () => makeStaff(["admin", "superadmin"]);

/** A deposit recorded in a use case that stays open, holding the trip's lock, until released. */
function depositHeldOpen(actor: StaffActor, tripId: string) {
  const holding = signal();
  const done = signal();
  const pays: UseCase<null, void> = async (ctx) => {
    await recordManualPayment(ctx, {
      tripId,
      amountCents: DEPOSIT_CENTS,
      method: "ZELLE",
      receivedAt: ctx.now,
      idempotencyKey: unique("pay"),
    });
    holding.send();
    await done.sent;
  };
  return { event: runUseCase(pays, null, actor), holding: holding.sent, release: done.send };
}

/** Backends of this database waiting for a lock another holds. */
async function waitingOnALock(): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from pg_stat_activity
         where datname = current_database() and wait_event_type = 'Lock'`
  );
  return rows[0].n;
}

describe("lockTrip's stamp", () => {
  it("returns the whole row and stamps it once with the transaction's time", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    const before = (await tripRow(trip.tripId))!;
    expect(before.figuresStaleAt).toBeNull();

    const seen = await inTransaction(async (tx) => {
      const version = async () =>
        (
          await tx.execute<{ ctid: string; stamped: boolean }>(
            sql`select ctid::text, figures_stale_at = now() as stamped from trip where id = ${trip.tripId}`
          )
        ).rows[0];
      const first = await lockTrip(tx, trip.tripId);
      const afterFirst = await version();
      const second = await lockTrip(tx, trip.tripId);
      return { first, second, afterFirst, afterSecond: await version() };
    });
    // The row as it was read under the lock, before the stamp.
    expect(seen.first).toEqual(before);
    expect(seen.afterFirst.stamped).toBe(true);
    // The second lock wrote nothing: the row version is the same.
    expect(seen.afterSecond).toEqual(seen.afterFirst);
    expect(seen.second).toMatchObject({ id: trip.tripId, updatedAt: before.updatedAt });

    const after = (await tripRow(trip.tripId))!;
    expect(after.figuresStaleAt).not.toBeNull();
    expect(after.updatedAt).toEqual(before.updatedAt);
    await refigure(trip.tripId);
    await expectCurrent(trip.tripId);
  });

  it("marks exactly the trips a use case locked or made, through savepoints", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const quoted = (days: number) =>
      makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(days) });
    const [locked, inSavepoint, inFailedSavepoint, someoneElses] = [
      await quoted(40),
      await quoted(41),
      await quoted(42),
      await quoted(43),
    ];
    await leaveBehind(someoneElses.tripId);
    const elsewhere = (await tripRow(someoneElses.tripId))!.figuresStaleAt;

    const event: UseCase<null, { made: string; marked: string[] }> = async (ctx) => {
      await lockTrip(ctx.tx, locked.tripId);
      await trySavepoint(ctx, (sp) => lockTrip(sp.tx, inSavepoint.tripId));
      const failed = await trySavepoint(ctx, async (sp) => {
        await lockTrip(sp.tx, inFailedSavepoint.tripId);
        throw new Error("this step fails");
      });
      expect(failed.ok).toBe(false);
      const made = await createTrip(ctx, {
        customer: {
          name: "Test Guest",
          email: `${unique("customer")}@guests.test`,
          source: "staff",
        },
        boats: [{ boatId: boat.boatId, ...tripWindow(44), guestCount: 6 }],
        source: "PHONE",
        send: { email: false, sms: false },
        ownerOk: { via: "PHONE" },
      });
      const marked = await ctx.tx.execute<{ id: string }>(
        sql`select id from trip where figures_stale_at = now()`
      );
      return { made: made.tripId, marked: marked.rows.map((r) => r.id) };
    };
    const { made, marked } = await runUseCase(event, null, staff.actor);
    expect(marked.sort()).toEqual([locked.tripId, inSavepoint.tripId, made].sort());

    // The drain refreshed those three and nothing else: not the trip whose savepoint was
    // undone (it was never stamped), and not the one another transaction left behind.
    for (const id of [locked.tripId, inSavepoint.tripId, made]) await expectCurrent(id);
    expect((await tripRow(inFailedSavepoint.tripId))!.figuresStaleAt).toBeNull();
    expect((await tripRow(someoneElses.tripId))!.figuresStaleAt).toEqual(elsewhere);

    // The next event on the left-behind trip stamps it again and picks it up.
    await runUseCase(addTripNote, { tripId: someoneElses.tripId, content: "Called" }, staff.actor);
    await expectCurrent(someoneElses.tripId);
  });

  it("leaves no stamp when the use case rolls back", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    const before = await expectCurrent(trip.tripId);
    const fails: UseCase<null, void> = async (ctx) => {
      await lockTrip(ctx.tx, trip.tripId);
      throw new Error("the event fails");
    };
    await expect(runUseCase(fails, null, staff.actor)).rejects.toThrow("the event fails");
    expect(await expectCurrent(trip.tripId)).toEqual(before);
  });
});

describe("the refresh's lock", () => {
  it("skips a trip another transaction holds, without waiting, and takes the rest in id order", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const a = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(50) });
    const b = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(51) });
    const c = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(52) });
    const ids = [a.tripId, b.tripId, c.tripId];
    const [held, ...free] = ids;

    const holding = signal();
    const done = signal();
    const holder = inTransaction(async (tx) => {
      await lockTrip(tx, held);
      holding.send();
      await done.sent;
    });
    await holding.sent;
    const got = await inTransaction((tx) => lockTripsForRefresh(tx, [...ids].reverse()));
    const refreshed = await inTransaction((tx) => figuresWrites.refreshTripFigures(tx, ids));
    done.send();
    await holder;

    expect(got).toEqual([...free].sort().map((id) => ({ id, stale: false })));
    expect(refreshed).toMatchObject({ refreshed: [...free].sort(), changed: [], skipped: 1 });
    // The holder was an inTransaction, which drains nothing: its trip is stamped, and seen as such.
    expect(await inTransaction((tx) => lockTripsForRefresh(tx, [held]))).toEqual([
      { id: held, stale: true },
    ]);
    await refigure(held);
  });

  it("isn't blocked by an event row being written on the trip", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    const holding = signal();
    const done = signal();
    // An insert that points at the trip takes a key share lock on it until it commits.
    const writer = inTransaction(async (tx) => {
      await tx.insert(events).values({
        tripId: trip.tripId,
        type: "note.added",
        actorKind: "SYSTEM",
        summary: "A row in flight",
      });
      holding.send();
      await done.sent;
    });
    await holding.sent;
    const got = await inTransaction((tx) => lockTripsForRefresh(tx, [trip.tripId]));
    done.send();
    await writer;
    expect(got).toEqual([{ id: trip.tripId, stale: false }]);
  });
});

describe("refreshTripFigures", () => {
  it("writes many rows in one statement: the missing, the different and the older, and only those", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const quoted = (days: number) =>
      makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(60 + days) });
    const [missing, edited, older, untouched, newer] = [
      await quoted(0),
      await quoted(1),
      await quoted(2),
      await quoted(3),
      await quoted(4),
    ];
    const before = await expectCurrent(untouched.tripId);
    const editedBefore = await expectCurrent(edited.tripId);
    const of = (tripId: string) => eq(tripFigures.tripId, tripId);
    await db.delete(tripFigures).where(of(missing.tripId));
    await db
      .update(tripFigures)
      .set({ kosNetCents: 1, sailsOn: "2001-01-01", firstStartAt: null })
      .where(of(edited.tripId));
    await db.update(tripFigures).set({ rulesVersion: 0 }).where(of(older.tripId));
    await db
      .update(tripFigures)
      .set({ rulesVersion: FIGURES_VERSION + 1, kosNetCents: 2 })
      .where(of(newer.tripId));
    await leaveBehind(newer.tripId);

    const ids = [missing, edited, older, untouched, newer].map((t) => t.tripId);
    const behind = await behindTripIds(db, { limit: 10_000 });
    expect(behind).toEqual([...behind].sort());
    expect(behind).toEqual(expect.arrayContaining([missing.tripId, older.tripId, newer.tripId]));
    expect(behind).not.toContain(untouched.tripId);
    // Hand-edited with no stamp: nothing flags it. Only working it out again finds it.
    expect(behind).not.toContain(edited.tripId);

    const result = await inTransaction((tx) => figuresWrites.refreshTripFigures(tx, ids));
    const changed = new Map(result.changed.map((c) => [c.tripId, c]));
    expect(result.refreshed.sort()).toEqual(ids.filter((id) => id !== newer.tripId).sort());
    expect(result).toMatchObject({ failed: [], skipped: 1 });
    expect([...changed.keys()].sort()).toEqual(
      [missing.tripId, edited.tripId, older.tripId].sort()
    );
    // A missing row on an unmarked trip is drift too: nothing that deletes a row stamps it.
    expect(changed.get(missing.tripId)).toMatchObject({ wasCurrent: true });
    expect(changed.get(missing.tripId)!.columns).toContain("kos_net_cents");
    // Drift: the trip wasn't stamped and its row was at this version, yet it differed.
    expect(changed.get(edited.tripId)).toEqual({
      tripId: edited.tripId,
      columns: ["kos_net_cents", "first_start_at", "sails_on"],
      wasCurrent: true,
    });
    expect(changed.get(older.tripId)).toEqual({
      tripId: older.tripId,
      columns: ["rules_version"],
      wasCurrent: false,
    });

    for (const t of [missing, edited, older]) await expectCurrent(t.tripId);
    expect((await storedFigures(edited.tripId))!.computedAt.getTime()).toBeGreaterThan(
      editedBefore.computedAt.getTime()
    );
    expect(await storedFigures(untouched.tripId)).toEqual(before);
    // A newer build's row is left as it is, stamp and all, for that build.
    expect(await storedFigures(newer.tripId)).toMatchObject({
      rulesVersion: FIGURES_VERSION + 1,
      kosNetCents: 2,
    });
    expect((await tripRow(newer.tripId))!.figuresStaleAt).not.toBeNull();

    // Safe to repeat: a second run writes nothing.
    const again = await inTransaction((tx) => figuresWrites.refreshTripFigures(tx, ids));
    expect(again).toMatchObject({ changed: [], failed: [], skipped: 1 });

    await db.update(tripFigures).set({ rulesVersion: 0 }).where(of(newer.tripId));
    await refigure(newer.tripId);
    await expectCurrent(newer.tripId);
  });

  it("leaves a trip it can't work out stamped, and still writes the others", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const bad = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(70) });
    const good = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(71) });
    await db.delete(tripFigures).where(inArray(tripFigures.tripId, [bad.tripId, good.tripId]));
    await leaveBehind(bad.tripId);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const money = await import("@/shared/money");
    const works = money.figuresFor;
    const spy = vi.spyOn(money, "figuresFor").mockImplementation((facts, timezone) => {
      if (facts.tripId === bad.tripId) throw new RangeError("not whole cents");
      return works(facts, timezone);
    });
    const result = await inTransaction((tx) =>
      figuresWrites.refreshTripFigures(tx, [bad.tripId, good.tripId])
    );
    spy.mockRestore();
    expect(logged).toHaveBeenCalledWith("[trip-figures]", bad.tripId, expect.any(RangeError));
    logged.mockRestore();

    expect(result).toMatchObject({ refreshed: [good.tripId], failed: [bad.tripId], skipped: 0 });
    await expectCurrent(good.tripId);
    expect(await storedFigures(bad.tripId)).toBeNull();
    expect((await tripRow(bad.tripId))!.figuresStaleAt).not.toBeNull();
    await refigure(bad.tripId);
    await expectCurrent(bad.tripId);
  });
});

describe("the drain after a use case", () => {
  it("never fails the event when the refresh throws, and leaves the trip behind", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    const before = await expectCurrent(trip.tripId);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const refresh = vi
      .spyOn(figuresWrites, "refreshTripFigures")
      .mockRejectedValueOnce(new Error("the refresh broke"));

    const paid = await zelle(staff.actor, trip.tripId, DEPOSIT_CENTS);
    refresh.mockRestore();
    expect(logged).toHaveBeenCalledWith("[trip-figures]", expect.any(Error));
    logged.mockRestore();

    // The payment is in and the trip is booked; only reports' copy is behind, and says so.
    expect(paid.reserve).toBe("reserved");
    expect((await tripRow(trip.tripId))!.stage).toBe("RESERVED");
    expect((await tripRow(trip.tripId))!.figuresStaleAt).not.toBeNull();
    expect(await storedFigures(trip.tripId)).toEqual(before);
    expect(await behindTripIds(db, { limit: 10_000 })).toContain(trip.tripId);

    await refigure(trip.tripId);
    expect(await expectCurrent(trip.tripId)).toMatchObject({ paidCents: DEPOSIT_CENTS });
  });

  it("ends with a correct row when a second event waits on the first", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    const first = depositHeldOpen(staff.actor, trip.tripId);
    await first.holding;
    const second = zelle(staff.actor, trip.tripId, TOTAL_CENTS - DEPOSIT_CENTS);
    // The second event is queued behind the first one's lock before the first commits.
    await vi.waitFor(async () => expect(await waitingOnALock()).toBeGreaterThan(0), {
      timeout: 10_000,
    });
    first.release();
    await Promise.all([first.event, second]);
    // Granted after the first committed, its lockTrip saw the first's stamp and put its own on,
    // so its drain stored both payments, whichever refresh got the trip first.
    expect(await expectCurrent(trip.tripId)).toMatchObject({
      paidCents: TOTAL_CENTS,
      balanceCents: 0,
      status: "PAID",
    });
  });

  it("lets a refresh skip a trip that is in use: its holder stores the change after its own commit", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    const held = depositHeldOpen(staff.actor, trip.tripId);
    await held.holding;
    // An earlier event's refresh arrives while the trip is held.
    const early = await inTransaction((tx) => figuresWrites.refreshTripFigures(tx, [trip.tripId]));
    expect(early).toEqual({ refreshed: [], changed: [], failed: [], skipped: 1 });
    expect(await storedFigures(trip.tripId)).toMatchObject({ paidCents: 0 });
    held.release();
    await held.event;
    expect(await expectCurrent(trip.tripId)).toMatchObject({ paidCents: DEPOSIT_CENTS });
  });
});

describe("a trip's figures through its money events", () => {
  it("equal a fresh working-out after each one", async () => {
    const staff = await founder();
    const guest = await makeGuest();
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    const window = tripWindow(30);
    const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window });
    const { tripId, tripBoatId } = trip;
    expect(await expectCurrent(tripId)).toMatchObject({
      timezone: ZONE,
      firstStartAt: window.startsAt,
      lastEndAt: window.endsAt,
      sailsOn: localDate(window.startsAt, ZONE),
      totalCents: TOTAL_CENTS,
      status: "UNPAID",
      isFleet: false,
    });

    const broker = await makeBroker({ rateBps: 1000 });
    await assignToBroker(tripId, broker.brokerId);
    await expectCurrent(tripId);

    // A second boat, earlier in the day, then dropped again.
    const earlier = tripWindow(29);
    const added = await runUseCase(
      addTripBoat,
      { tripId, boat: { boatId: (await makeBoat()).boatId, ...earlier, guestCount: 6 } },
      staff.actor
    );
    expect(await expectCurrent(tripId)).toMatchObject({ firstStartAt: earlier.startsAt });
    await runUseCase(
      dropTripBoat,
      { tripBoatId: added.tripBoatId, reason: "Guest changed plans" },
      staff.actor
    );
    expect(await expectCurrent(tripId)).toMatchObject({ firstStartAt: window.startsAt });

    const reprice = (charterUnitCents: number) =>
      runUseCase(
        priceTrip,
        {
          tripId,
          boats: [{ tripBoatId, charterUnitCents }],
          addOns: [],
          notifyGuest: false,
        },
        staff.actor
      );
    const priced = await reprice(120_000);
    expect(await expectCurrent(tripId)).toMatchObject({ totalCents: priced.totalCents });

    await runUseCase(setOwnerPay, { tripBoatId, ownerPayCents: 80_000 }, staff.actor);
    expect(await expectCurrent(tripId)).toMatchObject({ ownerPayCents: 80_000 });

    // The deposit by card: Reserved, with Stripe's fee and the broker's commission row, an
    // estimate until the commission is locked.
    const deposit = (await expectCurrent(tripId)).depositCents;
    const { sessionId, paymentId: cardPaymentId } = await openCheckout(
      tripId,
      guest.actor,
      "DEPOSIT"
    );
    const { paymentIntentId } = payCheckoutSession(sessionId, { feeCents: 1_850 });
    expect(await fulfillCheckoutFlow(sessionId, "webhook")).toMatchObject({ kind: "recorded" });
    const reserved = await expectCurrent(tripId);
    expect(reserved).toMatchObject({
      paidCents: deposit,
      status: "DEPOSIT_PAID",
      stripeFeesCents: 1_850,
      commissionEstimated: true,
    });
    expect(reserved.commissionCents).toBeGreaterThan(0);

    // A new price on a booked broker's trip moves the commission with no write to its row.
    await reprice(130_000);
    const repriced = await expectCurrent(tripId);
    expect(repriced.commissionCents).toBeGreaterThan(reserved.commissionCents);

    const balance = await zelle(staff.actor, tripId, repriced.balanceCents);
    expect(await expectCurrent(tripId)).toMatchObject({ balanceCents: 0, status: "PAID" });

    // A payment recorded by mistake, then taken back. It's above what's left, so it's asked first.
    const mistake = await zelle(staff.actor, tripId, 5_000, true);
    expect(await expectCurrent(tripId)).toMatchObject({ status: "OVERPAID" });
    await runUseCase(
      correctPayment,
      { paymentId: mistake.paymentId, reason: "Recorded twice", idempotencyKey: unique("fix") },
      staff.actor
    );
    expect(await expectCurrent(tripId)).toMatchObject({ status: "PAID" });

    // A goodwill refund with its credit line, waiting to be sent, then sent.
    const { refundId } = await refundPaymentFlow(
      {
        paymentId: balance.paymentId,
        amountCents: 20_000,
        reason: "GOODWILL",
        creditCents: 20_000,
        notifyGuest: false,
        idempotencyKey: unique("refund"),
        notSentYet: true,
      },
      staff.actor
    );
    const waiting = await expectCurrent(tripId);
    expect(waiting.keptCents).toBe(waiting.paidCents - 20_000);
    await runUseCase(
      markRefundSent,
      { refundId, sentOn: localDate(new Date(), ZONE), notifyGuest: false },
      staff.actor
    );
    const sent = await expectCurrent(tripId);
    expect(sent).toMatchObject({ refundedCents: 20_000, keptCents: sent.paidCents });

    // The card payment is disputed, and the bank sides with the guest.
    const dispute = (status: Stripe.Dispute.Status) =>
      runUseCase(
        syncDispute,
        {
          dispute: {
            id: `dp_test_${cardPaymentId.replaceAll("-", "")}`,
            object: "dispute",
            payment_intent: paymentIntentId,
            amount: deposit,
            status,
            reason: "fraudulent",
            created: Math.floor(Date.now() / 1000),
          } as unknown as Stripe.Dispute,
        },
        STRIPE_ACTOR
      );
    await dispute("needs_response");
    expect(await expectCurrent(tripId)).toMatchObject({ disputed: true });
    await dispute("lost");
    const lost = await expectCurrent(tripId);
    expect(lost).toMatchObject({ disputed: false, paidCents: sent.paidCents - deposit });

    await runUseCase(
      setTripCosts,
      {
        tripId,
        costs: [
          { kind: "FUEL", tripBoatId, label: "Fuel", vendor: null, amountCents: 12_000 },
          { kind: "OTHER", tripBoatId: null, label: "Flowers", vendor: null, amountCents: 3_000 },
        ],
        captainCosts: [{ tripBoatId, cents: 25_000 }],
      },
      staff.actor
    );
    expect(await expectCurrent(tripId)).toMatchObject({
      tripCostCents: 15_000,
      captainCostCents: 25_000,
    });

    // Stripe's fee, filled in late by the daily reconcile.
    await runUseCase(
      enrichStripePayment,
      {
        paymentId: cardPaymentId,
        stripeChargeId: null,
        stripeFeeCents: 2_222,
        stripeMethodType: null,
        method: null,
      },
      STRIPE_ACTOR
    );
    expect(await expectCurrent(tripId)).toMatchObject({ stripeFeesCents: 2_222 });

    await runUseCase(completeTrip, { tripId }, staff.actor, {
      now: new Date(window.endsAt.getTime() + HOUR_MS),
    });
    expect((await tripRow(tripId))!.stage).toBe("COMPLETED");
    await expectCurrent(tripId);
  });

  it("follow a cancellation with its refund, and a trip lost and reopened", async () => {
    const staff = await founder();
    const boat = await makeBoat();
    const cancelled = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(33) });
    const { paymentId } = await payInFull(staff.actor, cancelled.tripId);
    expect(await expectCurrent(cancelled.tripId)).toMatchObject({ grossCents: TOTAL_CENTS });
    await cancelAndRefundFlow(
      {
        tripId: cancelled.tripId,
        reason: "GUEST",
        notifyGuest: false,
        refundCents: TOTAL_CENTS - 10_000,
        sentPaymentIds: [paymentId],
        idempotencyKey: unique("cancel"),
      },
      staff.actor
    );
    expect((await tripRow(cancelled.tripId))!.stage).toBe("CANCELLED");
    // What was kept is the cancelled trip's gross.
    expect(await expectCurrent(cancelled.tripId)).toMatchObject({
      grossCents: 10_000,
      keptCents: 10_000,
    });

    const lost = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(34) });
    await runUseCase(markTripLost, { tripId: lost.tripId, reason: "PRICE" }, staff.actor);
    expect(await expectCurrent(lost.tripId)).toMatchObject({ grossCents: 0 });
    await runUseCase(reopenTrip, { tripId: lost.tripId }, staff.actor);
    expect(await expectCurrent(lost.tripId)).toMatchObject({ grossCents: TOTAL_CENTS });
  });

  it("has a row for a hidden Instant Book trip, gone when the trip is deleted", async () => {
    const guest = await makeGuest();
    const boat = await makeBoat({ instantBook: true });
    const started = await startInstantBookFlow(
      {
        boat: { boatId: boat.boatId, ...tripWindow(35), guestCount: 4 },
        addOns: [],
        expectedTotalCents: TOTAL_CENTS,
        option: "FULL",
        terms: TICKED,
      },
      guest.actor
    );
    expect((await tripRow(started.tripId))!.hiddenUntilPaid).toBe(true);
    await expectCurrent(started.tripId);

    // Hidden trips are caught up like any other, and left out of the count pages print.
    const countBefore = await figuresBehind(db);
    await leaveBehind(started.tripId);
    expect(await behindTripIds(db, { limit: 10_000 })).toContain(started.tripId);
    expect(await figuresBehind(db)).toBe(countBefore);

    const [pending] = await paymentsOf(started.tripId);
    expect(pending.state).toBe("PENDING");
    expect(
      await runUseCase(deleteAbandonedInstantBook, { tripId: started.tripId }, STRIPE_ACTOR)
    ).toEqual({ deleted: true });
    expect(await tripRow(started.tripId)).toBeNull();
    expect(await storedFigures(started.tripId)).toBeNull();
  });

  it("keep a trip in its month when every boat was removed by hand", async () => {
    const staff = await makeStaff();
    const window = tripWindow(36);
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId, { window });
    // The app refuses to drop a trip's last boat; no constraint does.
    await db
      .update(tripBoats)
      .set({ removedAt: new Date(), removedReason: "Removed by hand" })
      .where(eq(tripBoats.id, trip.tripBoatId));
    await refigure(trip.tripId);
    expect(await expectCurrent(trip.tripId)).toMatchObject({
      firstStartAt: null,
      lastEndAt: null,
      dueDate: null,
      sailsOn: localDate(window.startsAt, ZONE),
    });
  });
});

describe("a boat's region", () => {
  it("marks only the boat's trips with no region of their own, and the edit refreshes them", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const regionless = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(37) });
    const own = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(38) });
    const other = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId, {
      window: tripWindow(38),
    });
    // The app gives every new trip a region; rebuilt ones may have none.
    await db.update(trips).set({ regionId: null }).where(eq(trips.id, regionless.tripId));
    await db.update(trips).set({ regionId: null }).where(eq(trips.id, other.tripId));
    await refigure(regionless.tripId, other.tripId);
    expect(await expectCurrent(regionless.tripId)).toMatchObject({ timezone: ZONE });

    await inTransaction((tx) => markFiguresStaleForBoat(tx, boat.boatId));
    const stamped = await db
      .select({ id: trips.id, staleAt: trips.figuresStaleAt })
      .from(trips)
      .where(inArray(trips.id, [regionless.tripId, own.tripId, other.tripId]))
      .orderBy(asc(trips.id));
    expect(stamped.filter((t) => t.staleAt !== null).map((t) => t.id)).toEqual([regionless.tripId]);
    await refigure(regionless.tripId);
    // A move that would change an open trip's hours is refused, so both close first.
    for (const { tripId } of [regionless, own]) {
      await runUseCase(markTripLost, { tripId, reason: "PRICE" }, staff.actor);
    }

    await runUseCase(
      updateBoatBookingSettings,
      { boatId: boat.boatId, patch: { regionId: "chicago" } },
      staff.actor
    );
    expect(await expectCurrent(regionless.tripId)).toMatchObject({ timezone: "America/Chicago" });
    expect(await expectCurrent(own.tripId)).toMatchObject({ timezone: ZONE });
    expect(await expectCurrent(other.tripId)).toMatchObject({ timezone: ZONE });
  });
});

describe("the sweep's reads", () => {
  it("page every trip in id order", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(80) });
    await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(81) });
    const all = (await db.select({ id: trips.id }).from(trips).orderBy(asc(trips.id))).map(
      (t) => t.id
    );
    const paged: string[] = [];
    for (;;) {
      const page = await tripIdsAfter(db, { afterId: paged.at(-1), limit: 7 });
      paged.push(...page);
      if (page.length < 7) break;
    }
    expect(paged).toEqual(all);

    const behind = await behindTripIds(db, { limit: 10_000 });
    const [first, second] = behind;
    if (second) {
      expect(await behindTripIds(db, { afterId: first, limit: 1 })).toEqual([second]);
    }
  });
});

describe("the job steps", () => {
  it("catch up a trip left behind", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    await leaveBehind(trip.tripId);
    await db.delete(tripFigures).where(eq(tripFigures.tripId, trip.tripId));

    const run = await catchUpTripFiguresFlow();
    expect(run).toMatchObject({ ok: true, counts: { failed: 0, left: 0 } });
    expect(run.counts.changed).toBeGreaterThanOrEqual(1);
    await expectCurrent(trip.tripId);
    expect(await catchUpTripFiguresFlow()).toEqual({
      ok: true,
      counts: { refreshed: 0, changed: 0, failed: 0, left: 0 },
    });
  });

  it("audit names a hand-edited row as drift, repairs it, and fails", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    await expectCurrent(trip.tripId);
    await db.update(tripFigures).set({ kosNetCents: 1 }).where(eq(tripFigures.tripId, trip.tripId));
    const note = `${formatTripRef((await tripRow(trip.tripId))!.number)} differed: kos_net_cents`;

    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = await auditTripFiguresFlow();
    expect(logged).toHaveBeenCalledWith("[trip-figures]", note);
    logged.mockRestore();
    expect(run).toEqual({
      ok: false,
      counts: { checked: expect.any(Number), drifted: 1, failed: 0, skipped: 0 },
      notes: [note],
    });
    await expectCurrent(trip.tripId);
    expect(await auditTripFiguresFlow()).toMatchObject({ ok: true, counts: { drifted: 0 } });
  });

  it("audit names an unmarked trip with no row as drift", async () => {
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    await expectCurrent(trip.tripId);
    await db.delete(tripFigures).where(eq(tripFigures.tripId, trip.tripId));

    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = await auditTripFiguresFlow();
    logged.mockRestore();
    expect(run).toMatchObject({ ok: false, counts: { drifted: 1, failed: 0 } });
    expect(run.notes).toEqual([
      expect.stringMatching(`^${formatTripRef((await tripRow(trip.tripId))!.number)} differed: `),
    ]);
    await expectCurrent(trip.tripId);
  });
});
