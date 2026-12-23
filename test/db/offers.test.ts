import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { events, tripFigures, tripLines, trips } from "@/database/schema";
import type { OfferFields, OfferProblemReason, OfferTerms } from "@/features/offers/offer.types";
import { listOfferTrips, offerMoney } from "@/features/offers/queries/offer-results.reads";
import {
  checkOffer,
  getOfferSummary,
  getTripOfferTerms,
  getTripOfferUse,
  listOfferGuests,
  siteOfferFor,
} from "@/features/offers/queries/offers.reads";
import {
  changeOffer,
  claimOffer,
  createOffer,
  deleteOffer,
  removeOffer,
  turnOffer,
} from "@/features/offers/use-cases";
import { expireStaleCheckoutsFlow } from "@/features/payments/use-cases/expire-stale-checkouts.flow";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { startInstantBookFlow } from "@/features/payments/use-cases/start-instant-book.flow";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { cancelTrip } from "@/features/trips/use-cases/cancel-trip";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { markTripLost } from "@/features/trips/use-cases/mark-trip-lost";
import { priceTrip } from "@/features/trips/use-cases/price-trip";
import { reopenTrip } from "@/features/trips/use-cases/reopen-trip";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { addDays, teamToday } from "@/shared/domain/local-time";
import type { BookingSource } from "@/shared/domain/values";
import type { GuestActor, StaffActor } from "@/shared/lib/auth/actor";
import { ConflictError, InvalidFields, RuleError } from "@/shared/lib/errors";
import { runUseCase, type UseCase } from "@/shared/lib/use-case";
import { tripTotalCents } from "@/shared/money";
import {
  assignToBroker,
  linkClient,
  makeBoat,
  makeBroker,
  makeClient,
  makeGuest,
  makeStaff,
  paymentsOf,
  RATE,
  TICKED,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * Discount codes against a real database: what the unit tests can't show. The limit holds when two
 * people book at once, a use comes back by itself, and an edit and a claim wait for each other.
 * Prices with a code are test/db/offer-pricing.test.ts.
 */

const MINUTE_MS = 60_000;
/** The fixture boat's $1,000 charter with 10% off, plus the 3.99% fee on $900. */
const WITH_TEN_PERCENT = 93_591;

const today = () => teamToday(new Date());

/** A code no other test or run has. */
const newCode = () => unique("T").replace(/-/g, "").toUpperCase().slice(-20);

const fieldsFor = (over: Partial<OfferFields> = {}): OfferFields => ({
  name: "Test offer",
  code: newCode(),
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsOn: today(),
  bookBy: null,
  maxUses: null,
  showOnSite: false,
  pickedCustomerIds: [],
  ...over,
});

async function makeOffer(
  staff: StaffActor,
  over: Partial<OfferFields> = {}
): Promise<{ offerId: string; code: string; fields: OfferFields }> {
  const fields = fieldsFor(over);
  const { offerId } = await runUseCase(createOffer, fields, staff);
  return { offerId, code: fields.code, fields };
}

/** A new trip for this customer on a boat of its own: Requested, at $1,000, with the code if given. */
async function makeRequest(
  staff: StaffActor,
  customerId: string,
  o: { offerCode?: string; source?: BookingSource } = {}
): Promise<string> {
  const boat = await makeBoat();
  const { tripId } = await runUseCase(
    createTrip,
    {
      customer: { customerId },
      boats: [{ boatId: boat.boatId, ...tripWindow(30), guestCount: 4 }],
      source: o.source ?? "PHONE",
      price: { addOns: [], offerCode: o.offerCode },
      acknowledgeWarnings: true,
    },
    staff
  );
  return tripId;
}

/** Books it: quoted, then paid in full at whatever it costs. */
async function book(staff: StaffActor, tripId: string): Promise<void> {
  const { sendQuote } = await import("@/features/trips/use-cases/send-quote");
  await runUseCase(
    sendQuote,
    { tripId, email: false, sms: false, ownerOk: { via: "PHONE" }, acknowledgeWarnings: true },
    staff
  );
  const lines = await db.select().from(tripLines).where(eq(tripLines.tripId, tripId));
  await runUseCase(
    recordManualPayment,
    {
      tripId,
      amountCents: tripTotalCents(lines),
      method: "ZELLE",
      receivedAt: new Date(),
      reference: unique("zelle"),
      idempotencyKey: unique("pay"),
    },
    staff
  );
  expect((await tripRow(tripId))!.bookedAt).not.toBeNull();
}

/** The claim as a booking runs it: the trip is held first, then the code is claimed. */
const claimOn: UseCase<{ tripId: string; code: string }, OfferTerms> = async (ctx, input) => {
  await lockTrip(ctx.tx, input.tripId);
  return claimOffer(ctx, { ...input, charterCents: RATE.guestPriceCents });
};
const claim = (staff: StaffActor, tripId: string, code: string) =>
  runUseCase(claimOn, { tripId, code }, staff);

const removeFrom: UseCase<{ tripId: string }, { code: string } | null> = async (ctx, input) => {
  await lockTrip(ctx.tx, input.tripId);
  return removeOffer(ctx, input);
};

/** It was refused for this reason and no other. */
function expectRefusal(error: unknown, reason: OfferProblemReason | "STAGE" | "PAID"): void {
  expect(error).toBeInstanceOf(RuleError);
  expect((error as RuleError).violations.map((v) => v.code)).toEqual([`OFFER_${reason}`]);
}

async function expectRefused(
  run: Promise<unknown>,
  reason: OfferProblemReason | "STAGE" | "PAID"
): Promise<void> {
  const [result] = await Promise.allSettled([run]);
  expectRefusal(result.status === "rejected" ? result.reason : null, reason);
}

const counts = async (offerId: string) => {
  const offer = await getOfferSummary(db, offerId, new Date());
  return { used: offer!.used, booked: offer!.booked };
};

/**
 * Runs `first` and holds its transaction open once it calls `done`, starts `second`, checks that it
 * waits (or, with `waits` false, that it finishes meanwhile), then lets the first commit. Answers
 * with how the second one ended.
 */
async function whileHeld(
  first: (done: () => Promise<void>) => Promise<unknown>,
  second: () => Promise<unknown>,
  waits = true
): Promise<PromiseSettledResult<unknown>> {
  let hasLocks = () => {};
  let release = () => {};
  const locked = new Promise<void>((resolve) => (hasLocks = resolve));
  const letGo = new Promise<void>((resolve) => (release = resolve));
  const held = first(async () => {
    hasLocks();
    await letGo;
  });
  await Promise.race([locked, held]); // `held` ends first only when it failed, and throws here
  const outcome = Promise.allSettled([second()]).then(([result]) => result);
  const waited = await Promise.race([
    outcome.then(() => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(true), waits ? 2_000 : 20_000)),
  ]);
  release();
  await held;
  expect(waited).toBe(waits);
  return outcome;
}

/** An Instant Book by a signed-in guest, as the booking page sends it. */
function instantBook(guest: GuestActor, boatId: string, offerCode: string) {
  return startInstantBookFlow(
    {
      boat: { boatId, ...tripWindow(21), guestCount: 4 },
      addOns: [],
      offerCode,
      expectedTotalCents: WITH_TEN_PERCENT,
      terms: TICKED,
      option: "FULL",
    },
    guest
  );
}

/** Claims the code on the trip and keeps the transaction open until it's let go. */
const claimAndHold =
  (staff: StaffActor, tripId: string, code: string) => (done: () => Promise<void>) =>
    runUseCase(
      async (ctx, input: { tripId: string; code: string }) => {
        await claimOn(ctx, input);
        await done();
      },
      { tripId, code },
      staff
    );

const newGuest = async () => (await makeClient(null)).customerId;

describe("the limit", () => {
  it("gives the last use to one of two people claiming it at once", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, { maxUses: 1 });
    const mine = await makeRequest(staff, await newGuest());
    const theirs = await makeRequest(staff, await newGuest());

    // The first claim is made and not committed. The second waits for it, then counts it.
    const second = await whileHeld(claimAndHold(staff, mine, code), () =>
      claim(staff, theirs, code)
    );
    expectRefusal(second.status === "rejected" ? second.reason : null, "USED_UP");

    expect((await tripRow(mine))!.offerId).toBe(offerId);
    expect((await tripRow(theirs))!.offerId).toBeNull();
    expect(await counts(offerId)).toEqual({ used: 1, booked: 0 });
  });

  it("lets only one of two Instant Books started at once have the last use", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, { maxUses: 1 });
    const boats = [await makeBoat({ instantBook: true }), await makeBoat({ instantBook: true })];
    const guests = [await makeGuest(), await makeGuest()];

    const results = await Promise.allSettled(
      boats.map((boat, i) => instantBook(guests[i].actor, boat.boatId, code))
    );
    const refused = results.filter((r) => r.status === "rejected");
    expect(refused).toHaveLength(1);
    expectRefusal(refused[0].reason, "USED_UP");
    // The one refused left no trip behind, and the one in checkout counts as used.
    const withIt = await db.select().from(trips).where(eq(trips.offerId, offerId));
    expect(withIt).toHaveLength(1);
    expect(await counts(offerId)).toEqual({ used: 1, booked: 0 });
  });

  it("holds however many try at once", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, { maxUses: 2 });
    const requests: string[] = [];
    for (let n = 0; n < 5; n += 1) requests.push(await makeRequest(staff, await newGuest()));

    const results = await Promise.allSettled(requests.map((id) => claim(staff, id, code)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    for (const r of results) if (r.status === "rejected") expectRefusal(r.reason, "USED_UP");
    expect(await counts(offerId)).toEqual({ used: 2, booked: 0 });
  });

  it("never lets a guest's own open requests keep them from the last use", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, { maxUses: 1 });
    const robin = await newGuest();
    const first = await makeRequest(staff, robin, { offerCode: code });
    // The owner of the first boat hasn't answered: Robin asks for another with the same code.
    const second = await makeRequest(staff, robin, { offerCode: code });
    expect((await tripRow(second))!.offerId).toBe(offerId);
    // The Offers pages count both, and nobody else gets a use.
    expect(await counts(offerId)).toEqual({ used: 2, booked: 0 });
    await expectRefused(claim(staff, await makeRequest(staff, await newGuest()), code), "USED_UP");
    // Once one is booked, it's the once per guest that stops the next.
    await book(staff, first);
    await expectRefused(claim(staff, await makeRequest(staff, robin), code), "ALREADY_USED");
  });

  it("never holds up a change to a trip that has the code: its line only needs the offer to stay", async () => {
    const { actor: staff } = await makeStaff();
    const { code } = await makeOffer(staff);
    const has = await makeRequest(staff, await newGuest(), { offerCode: code });
    const claiming = await makeRequest(staff, await newGuest());
    const change = await whileHeld(
      claimAndHold(staff, claiming, code),
      () => runUseCase(priceTrip, { tripId: has, boats: [], addOns: [] }, staff),
      false
    );
    expect(change.status).toBe("fulfilled");
  });

  it("gets a use back when an Instant Book is abandoned, without anyone doing anything", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, { maxUses: 1 });
    const first = await makeGuest();
    const second = await makeGuest();
    const boat = await makeBoat({ instantBook: true });

    const started = await instantBook(first.actor, boat.boatId, code);
    expect(await counts(offerId)).toEqual({ used: 1, booked: 0 });
    const other = await makeBoat({ instantBook: true });
    await expectRefused(instantBook(second.actor, other.boatId, code), "USED_UP");

    const [payment] = await paymentsOf(started.tripId);
    await expireStaleCheckoutsFlow(new Date(payment.checkoutExpiresAt!.getTime() + 16 * MINUTE_MS));
    expect(await tripRow(started.tripId)).toBeNull();
    expect(await counts(offerId)).toEqual({ used: 0, booked: 0 });

    // The first guest can come back to it, and so could anyone.
    const again = await instantBook(first.actor, boat.boatId, code);
    expect((await tripRow(again.tripId))!.offerId).toBe(offerId);
  });

  it("gets it back from a lost and a cancelled trip, and goes past it when one is reopened", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, { maxUses: 1 });
    const lost = await makeRequest(staff, await newGuest(), { offerCode: code });
    await runUseCase(markTripLost, { tripId: lost, reason: "PRICE" }, staff);
    expect(await counts(offerId)).toEqual({ used: 0, booked: 0 });

    const cancelled = await makeRequest(staff, await newGuest(), { offerCode: code });
    await book(staff, cancelled);
    expect(await counts(offerId)).toEqual({ used: 1, booked: 1 });
    await runUseCase(
      cancelTrip,
      { tripId: cancelled, reason: "WEATHER", notifyGuest: false },
      staff
    );
    expect(await counts(offerId)).toEqual({ used: 0, booked: 0 });

    await claim(staff, await makeRequest(staff, await newGuest()), code);
    await runUseCase(reopenTrip, { tripId: lost }, staff);
    expect((await tripRow(lost))!.offerId).toBe(offerId);
    expect(await getTripOfferUse(db, lost)).toEqual({ code, used: 2, booked: 0, maxUses: 1 });
  });
});

describe("who can use it", () => {
  it("is once per guest: refused once a trip with it is booked, never by one that isn't", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const robin = await newGuest();
    const first = await makeRequest(staff, robin, { offerCode: code });
    // An unanswered request with the code doesn't lock them out of it.
    const second = await makeRequest(staff, robin);
    await claim(staff, second, code);
    await runUseCase(removeFrom, { tripId: second }, staff);
    expect((await tripRow(second))!.offerId).toBeNull();

    await book(staff, first);
    await expectRefused(claim(staff, second, code), "ALREADY_USED");
    // Someone else still can.
    await claim(staff, await makeRequest(staff, await newGuest()), code);
    expect(await counts(offerId)).toEqual({ used: 2, booked: 1 });
  });

  it("is for a first booking only while no other trip of theirs was ever booked", async () => {
    const { actor: staff } = await makeStaff();
    const { code } = await makeOffer(staff, { openTo: "FIRST_BOOKING" });
    const robin = await newGuest();
    const lost = await makeRequest(staff, robin);
    await runUseCase(markTripLost, { tripId: lost, reason: "NO_ANSWER" }, staff);
    const next = await makeRequest(staff, robin);
    await claim(staff, next, code); // a lost request isn't a booking
    await runUseCase(removeFrom, { tripId: next }, staff);

    const booked = await makeRequest(staff, robin);
    await book(staff, booked);
    await runUseCase(cancelTrip, { tripId: booked, reason: "GUEST", notifyGuest: false }, staff);
    await expectRefused(claim(staff, next, code), "NOT_FIRST_BOOKING"); // cancelled, but it was booked
  });

  it("works for the picked guests, and reads as unknown to everyone else", async () => {
    const { actor: staff } = await makeStaff();
    const robin = await newGuest();
    const dana = await newGuest();
    const { offerId, code, fields } = await makeOffer(staff, {
      openTo: "PICKED",
      pickedCustomerIds: [robin],
    });
    await claim(staff, await makeRequest(staff, robin), code);
    const danas = await makeRequest(staff, dana);
    await expectRefused(claim(staff, danas, code), "NOT_VALID");

    const ask = (guest: { customerId: string | null } | null) =>
      checkOffer(db, { code, charterCents: null, guest, now: new Date() });
    expect(await ask(null)).toMatchObject({ ok: false, reason: "SIGN_IN" });
    expect(await ask({ customerId: null })).toMatchObject({ ok: false, reason: "NOT_VALID" });
    expect(await ask({ customerId: robin })).toMatchObject({ ok: true });

    // Guests can be added after a trip has it.
    await runUseCase(
      changeOffer,
      { offerId, fields: { ...fields, pickedCustomerIds: [robin, dana] } },
      staff
    );
    expect((await listOfferGuests(db, offerId)).map((g) => g.customerId).sort()).toEqual(
      [robin, dana].sort()
    );
    await claim(staff, danas, code);
  });

  it("refuses a broker's client, a trip a broker has, and a booking site's trip", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const broker = await makeBroker();

    const robin = await newGuest();
    const robins = await makeRequest(staff, robin);
    await linkClient(robin, broker.brokerId);
    await expectRefused(claim(staff, robins, code), "NOT_ON_THIS_TRIP");

    const dana = await newGuest();
    const danas = await makeRequest(staff, dana);
    await assignToBroker(danas, broker.brokerId);
    await linkClient(dana, null); // KOS's guest again, on a trip the broker still has
    await expectRefused(claim(staff, danas, code), "NOT_ON_THIS_TRIP");

    const site = await makeRequest(staff, await newGuest(), { source: "BOATSETTER" });
    await expectRefused(claim(staff, site, code), "NOT_ON_THIS_TRIP");
    expect(await counts(offerId)).toEqual({ used: 0, booked: 0 });

    // Nor may one be picked.
    const sam = (await makeClient(broker.brokerId)).customerId;
    await expect(
      makeOffer(staff, { openTo: "PICKED", pickedCustomerIds: [sam] })
    ).rejects.toBeInstanceOf(InvalidFields);
  });

  it("can't go on or come off once the trip is booked", async () => {
    const { actor: staff } = await makeStaff();
    const { code } = await makeOffer(staff);
    const withIt = await makeRequest(staff, await newGuest(), { offerCode: code });
    await book(staff, withIt);
    await expectRefused(runUseCase(removeFrom, { tripId: withIt }, staff), "STAGE");
    const without = await makeRequest(staff, await newGuest());
    await book(staff, without);
    await expectRefused(claim(staff, without, code), "STAGE");
  });
});

describe("changing an offer", () => {
  it("waits for a claim, then finds its terms fixed", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code, fields } = await makeOffer(staff);
    const trip = await makeRequest(staff, await newGuest());

    const edit = await whileHeld(claimAndHold(staff, trip, code), () =>
      runUseCase(changeOffer, { offerId, fields: { ...fields, percentBps: 5000 } }, staff)
    );
    expect(edit).toMatchObject({ status: "rejected" });
    const error = edit.status === "rejected" ? edit.reason : null;
    expect(error).toBeInstanceOf(InvalidFields);
    expect(Object.keys((error as InvalidFields).fieldErrors)).toEqual(["percentBps"]);
    expect(await getTripOfferTerms(db, trip)).toMatchObject({ code, percentBps: 1000 });
  });

  it("makes a claim wait, then claim what it says now", async () => {
    const { actor: staff } = await makeStaff();
    const editAndHold = (offerId: string, fields: OfferFields) => (done: () => Promise<void>) =>
      runUseCase(
        async (ctx, input: { offerId: string; fields: OfferFields }) => {
          await changeOffer(ctx, input);
          await done();
        },
        { offerId, fields },
        staff
      );

    // Changed percent: the claim gets the new one.
    const one = await makeOffer(staff);
    const trip = await makeRequest(staff, await newGuest());
    const claimed = await whileHeld(
      editAndHold(one.offerId, { ...one.fields, percentBps: 500 }),
      () => claim(staff, trip, one.code)
    );
    expect(claimed).toMatchObject({ status: "fulfilled", value: { percentBps: 500 } });

    // Changed code: the old one is nobody's any more.
    const two = await makeOffer(staff);
    const other = await makeRequest(staff, await newGuest());
    const gone = await whileHeld(editAndHold(two.offerId, { ...two.fields, code: newCode() }), () =>
      claim(staff, other, two.code)
    );
    expectRefusal(gone.status === "rejected" ? gone.reason : null, "NOT_VALID");
  });

  it("keeps the limit at or above its uses, and codes unique", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code, fields } = await makeOffer(staff, { maxUses: 5 });
    await claim(staff, await makeRequest(staff, await newGuest()), code);
    await claim(staff, await makeRequest(staff, await newGuest()), code);
    const limit = (maxUses: number) =>
      runUseCase(changeOffer, { offerId, fields: { ...fields, maxUses } }, staff);
    await expect(limit(1)).rejects.toMatchObject({
      fieldErrors: { maxUses: [expect.stringContaining("2 trips")] },
    });
    await limit(2);
    expect(await getOfferSummary(db, offerId, new Date())).toMatchObject({
      maxUses: 2,
      status: "USED_UP",
      locked: true,
    });
    await expect(makeOffer(staff, { code })).rejects.toMatchObject({
      fieldErrors: { code: [`Another offer already uses ${code}.`] },
    });
  });

  it("stops new claims once it's off or over, and leaves the trips that have it", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, { bookBy: addDays(today(), 1) });
    const kept = await makeRequest(staff, await newGuest(), { offerCode: code });
    const next = await makeRequest(staff, await newGuest());

    const later = new Date(Date.now() + 3 * 24 * 60 * MINUTE_MS);
    await expectRefused(
      runUseCase(claimOn, { tripId: next, code }, staff, { now: later }),
      "ENDED"
    );
    await runUseCase(turnOffer, { offerId, on: false }, staff);
    await expectRefused(claim(staff, next, code), "NOT_VALID");
    expect(await getTripOfferTerms(db, kept)).toMatchObject({ code, percentBps: 1000 });
    await claim(staff, kept, code); // sent back with a reprice: still its code

    await runUseCase(turnOffer, { offerId, on: true }, staff);
    await claim(staff, next, code);
  });

  it("deletes one that is on no trip, and keeps one a lost trip has", async () => {
    const { actor: staff, userId } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, {
      openTo: "PICKED",
      pickedCustomerIds: [await newGuest()],
    });
    await runUseCase(deleteOffer, { offerId }, staff);
    expect(await getOfferSummary(db, offerId, new Date())).toBeNull();

    const kept = await makeOffer(staff);
    const lost = await makeRequest(staff, await newGuest(), { offerCode: kept.code });
    await runUseCase(markTripLost, { tripId: lost, reason: "OTHER" }, staff);
    await expect(runUseCase(deleteOffer, { offerId: kept.offerId }, staff)).rejects.toBeInstanceOf(
      ConflictError
    );

    // The history of all of it is on whoever did it.
    const logged = await db
      .select({ type: events.type, summary: events.summary })
      .from(events)
      .where(eq(events.subjectUserId, userId));
    expect(logged).toContainEqual({
      type: EVENT_TYPES.OFFER_CREATED,
      summary: `Offer made: ${code}, 10% off the charter`,
    });
    expect(logged).toContainEqual({
      type: EVENT_TYPES.OFFER_CHANGED,
      summary: `Offer deleted: ${code}, 10% off the charter`,
    });
  });
});

describe("the pages", () => {
  it("adds up what an offer did over its booked trips, and lists every trip", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const booked = await makeRequest(staff, await newGuest(), { offerCode: code });
    await book(staff, booked);
    const asked = await makeRequest(staff, await newGuest(), { offerCode: code });
    // An Instant Book in checkout counts as used, and isn't listed.
    const guest = await makeGuest();
    const boat = await makeBoat({ instantBook: true });
    await instantBook(guest.actor, boat.boatId, code);

    expect(await counts(offerId)).toEqual({ used: 3, booked: 1 });
    const [figures] = await db.select().from(tripFigures).where(eq(tripFigures.tripId, booked));
    expect(figures.grossCents).toBe(WITH_TEN_PERCENT);
    expect(await offerMoney(db, offerId)).toEqual({
      guestsSavedCents: 10_000,
      bookedCents: figures.grossCents,
      kosKeepsCents: figures.kosKeepsCents,
    });
    const listed = await listOfferTrips(db, offerId);
    expect(listed.map((t) => t.tripId)).toEqual([asked, booked]);
    for (const t of listed) {
      expect(t).toMatchObject({ savedCents: 10_000, totalCents: WITH_TEN_PERCENT });
    }
    const [line] = await db
      .select()
      .from(tripLines)
      .where(and(eq(tripLines.tripId, booked), eq(tripLines.offerId, offerId)));
    expect(line).toMatchObject({ kind: "DISCOUNT", amountCents: -10_000 });
  });

  it("names the newest offer shown on the website that works for the visitor", async () => {
    const { actor: staff } = await makeStaff();
    const robin = await newGuest();
    const forAll = await makeOffer(staff, { showOnSite: true });
    const forRobin = await makeOffer(staff, {
      showOnSite: true,
      openTo: "PICKED",
      pickedCustomerIds: [robin],
    });
    const shown = async (guest: { customerId: string } | null) =>
      (await siteOfferFor(db, { guest, now: new Date() }))?.code;
    expect(await shown(null)).toBe(forAll.code);
    expect(await shown({ customerId: robin })).toBe(forRobin.code);

    // A broker's client sees none.
    const broker = await makeBroker();
    const sam = (await makeClient(broker.brokerId)).customerId;
    expect(await shown({ customerId: sam })).toBeUndefined();

    for (const { offerId } of [forAll, forRobin]) {
      await runUseCase(turnOffer, { offerId, on: false }, staff);
    }
    expect([forAll.code, forRobin.code]).not.toContain(await shown({ customerId: robin }));
  });
});
