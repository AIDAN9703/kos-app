import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { events, tripFigures, tripLines, trips } from "@/database/schema";
import type { OfferFields, OfferProblemReason, OfferTerms } from "@/features/offers/offer.types";
import { listOfferTrips, offerMoney } from "@/features/offers/queries/offer-results.reads";
import {
  checkOffer,
  getOfferSummary,
  getSpentCode,
  getTripOfferTerms,
  getTripOfferUse,
  listOfferGuests,
  siteOfferFor,
} from "@/features/offers/queries/offers.reads";
import { moveOfferPicks } from "@/features/offers/queries/offers.writes";
import {
  changeOffer,
  claimOffer,
  createOffer,
  deleteOffer,
  removeOffer,
  turnOffer,
} from "@/features/offers/use-cases";
import { lockPayment } from "@/features/payments/queries/payments.writes";
import { closeSameCodeCheckoutsFlow } from "@/features/payments/use-cases/close-same-code-checkouts.flow";
import { ensureStripeCustomerFlow } from "@/features/payments/use-cases/ensure-stripe-customer.flow";
import { expireStaleCheckoutsFlow } from "@/features/payments/use-cases/expire-stale-checkouts.flow";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { prepareCheckout } from "@/features/payments/use-cases/prepare-checkout";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { refundPaymentFlow } from "@/features/payments/use-cases/refund-payment.flow";
import { startCheckoutFlow } from "@/features/payments/use-cases/start-checkout.flow";
import { startInstantBookFlow } from "@/features/payments/use-cases/start-instant-book.flow";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { cancelTrip } from "@/features/trips/use-cases/cancel-trip";
import { changeTripCode } from "@/features/trips/use-cases/change-trip-code";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { markTripLost } from "@/features/trips/use-cases/mark-trip-lost";
import { priceTrip } from "@/features/trips/use-cases/price-trip";
import { reopenTrip } from "@/features/trips/use-cases/reopen-trip";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { addDays, teamToday } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { BookingSource } from "@/shared/domain/values";
import type { GuestActor, StaffActor } from "@/shared/lib/auth/actor";
import { ConflictError, InvalidFields, RuleError } from "@/shared/lib/errors";
import { inTransaction, runUseCase, type UseCase } from "@/shared/lib/use-case";
import { formatCents, tripTotalCents } from "@/shared/money";
import {
  assignToBroker,
  busyRowsOf,
  eventsOf,
  linkClient,
  makeBoat,
  makeBroker,
  makeClient,
  makeGuest,
  makeStaff,
  openCheckout,
  outside,
  payCheckoutSession,
  paymentsOf,
  RATE,
  TICKED,
  TOTAL_CENTS,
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

/** Quoted: from here it can be paid. */
async function sendIt(staff: StaffActor, tripId: string): Promise<void> {
  const { sendQuote } = await import("@/features/trips/use-cases/send-quote");
  await runUseCase(
    sendQuote,
    { tripId, email: false, sms: false, ownerOk: { via: "PHONE" }, acknowledgeWarnings: true },
    staff
  );
}

const totalOf = async (tripId: string) =>
  tripTotalCents(await db.select().from(tripLines).where(eq(tripLines.tripId, tripId)));

/** Paid in full at whatever it costs, by Zelle: staff record it, and it's booked. */
async function payByHand(staff: StaffActor, tripId: string): Promise<void> {
  await runUseCase(
    recordManualPayment,
    {
      tripId,
      amountCents: await totalOf(tripId),
      method: "ZELLE",
      receivedAt: new Date(),
      reference: unique("zelle"),
      idempotencyKey: unique("pay"),
    },
    staff
  );
  expect((await tripRow(tripId))!.bookedAt).not.toBeNull();
}

/** Books it: quoted, then paid in full. */
async function book(staff: StaffActor, tripId: string): Promise<void> {
  await sendIt(staff, tripId);
  await payByHand(staff, tripId);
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

describe("a code is for one booking", () => {
  /** Two quotes of one guest, each with its code on, and the guest who pays them. */
  async function twoQuotes(staff: StaffActor, codes: [string, string]) {
    const { actor: guest } = await makeGuest();
    const robin = await newGuest();
    const first = await makeRequest(staff, robin, { offerCode: codes[0] });
    const second = await makeRequest(staff, robin, { offerCode: codes[1] });
    await sendIt(staff, first);
    await sendIt(staff, second);
    return { guest, first, second };
  }

  const refOf = async (tripId: string) => formatTripRef((await tripRow(tripId))!.number);
  const stripeSays = (sessionId: string) => outside.sessions.get(sessionId)!.status;
  const pay = (tripId: string, guest: GuestActor) =>
    startCheckoutFlow({ tripId, option: "FULL", terms: TICKED }, guest);

  /** The checkout was refused in these words, with no code left on the trip and nothing to pay open. */
  async function expectCodeOff(
    run: Promise<unknown>,
    tripId: string,
    o: { reason: OfferProblemReason; because: string }
  ): Promise<void> {
    const [result] = await Promise.allSettled([run]);
    const error = result.status === "rejected" ? result.reason : null;
    expectRefusal(error, o.reason);
    expect((error as RuleError).violations[0].message).toBe(
      `${o.because} Nothing was charged. It's now ${formatCents(TOTAL_CENTS)}: check the price, then press again.`
    );
    expect((await tripRow(tripId))!.offerId).toBeNull();
    expect(await totalOf(tripId)).toBe(TOTAL_CENTS);
    const states = (await paymentsOf(tripId)).map((p) => p.state);
    expect(states.filter((state) => state !== "CANCELLED")).toEqual([]);
  }

  it.each([
    ["anyone's", {}],
    ["a first booking's", { openTo: "FIRST_BOOKING" }],
    ["the last use", { maxUses: 1 }],
  ] as const)("comes off the second trip once the first is paid: %s", async (_, over) => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, over);
    const { guest, first, second } = await twoQuotes(staff, [code, code]);

    const { sessionId } = await openCheckout(first, guest, "FULL");
    payCheckoutSession(sessionId);
    await fulfillCheckoutFlow(sessionId, "webhook");
    expect((await tripRow(first))!.bookedAt).not.toBeNull();

    await expectCodeOff(pay(second, guest), second, {
      reason: "ALREADY_USED",
      because: `You've already used ${code}, so it came off.`,
    });
    // Logged as any change of code is, with why; and the use is given back.
    const [logged] = (await eventsOf(second, EVENT_TYPES.PRICED)).slice(-1);
    expect(logged.summary).toContain(
      `${code} taken off: This guest already used ${code} on ${await refOf(first)}.`
    );
    expect(await counts(offerId)).toEqual({ used: 1, booked: 1 });

    // They press again: the price they've now seen.
    const again = await openCheckout(second, guest, "FULL");
    expect(outside.sessions.get(again.sessionId)!.amount_total).toBe(TOTAL_CENTS);
    // The first keeps its deal.
    expect(await totalOf(first)).toBe(WITH_TEN_PERCENT);
  });

  it("comes off a first booking's other code too, and while the first's bank payment clears", async () => {
    const { actor: staff } = await makeStaff();
    const one = await makeOffer(staff, { openTo: "FIRST_BOOKING" });
    const two = await makeOffer(staff, { openTo: "FIRST_BOOKING" });
    const { guest, first, second } = await twoQuotes(staff, [one.code, two.code]);
    const { sessionId } = await openCheckout(first, guest, "FULL");
    payCheckoutSession(sessionId, { bankDebit: "clearing" });
    await fulfillCheckoutFlow(sessionId, "webhook");
    expect((await tripRow(first))!.stage).toBe("QUOTED");
    await expectCodeOff(pay(second, guest), second, {
      reason: "NOT_FIRST_BOOKING",
      because: `${two.code} is for a first booking, so it came off.`,
    });
  });

  it("counts as used on a trip that's paid but not booked, until the money is given back", async () => {
    const { actor: staff } = await makeStaff();
    const { code } = await makeOffer(staff);
    const { first, second } = await twoQuotes(staff, [code, code]);
    // Money that doesn't book it, as a payment that lands after its dates were taken.
    const amountCents = 10_000;
    const { paymentId, reserve } = await runUseCase(
      recordManualPayment,
      {
        tripId: first,
        amountCents,
        method: "ZELLE",
        receivedAt: new Date(),
        reference: unique("zelle"),
        idempotencyKey: unique("pay"),
      },
      staff
    );
    expect(reserve).toBe("not_enough");
    expect((await tripRow(first))!.stage).toBe("QUOTED");
    const spent = { code, reason: "ALREADY_USED", tripRef: await refOf(first) };
    expect(await getSpentCode(db, second)).toEqual(spent);

    const { actor: founder } = await makeStaff(["admin", "superadmin"]); // refunds are theirs
    await refundPaymentFlow(
      {
        paymentId,
        amountCents,
        reason: "CANCELLATION",
        creditCents: 0,
        notifyGuest: false,
        idempotencyKey: unique("refund"),
      },
      founder
    );
    expect(await getSpentCode(db, second)).toBeNull();
  });

  it("stays on a trip that had it before the offer was turned off", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const { guest, first } = await twoQuotes(staff, [code, code]);
    await runUseCase(turnOffer, { offerId, on: false }, staff);
    const { sessionId } = await openCheckout(first, guest, "FULL");
    expect(outside.sessions.get(sessionId)!.amount_total).toBe(WITH_TEN_PERCENT);
  });

  it("has one open checkout: the last one opened, whichever trip that is", async () => {
    const { actor: staff } = await makeStaff();
    const { code } = await makeOffer(staff);
    const { guest, first, second } = await twoQuotes(staff, [code, code]);
    const a = await openCheckout(first, guest, "FULL");
    const b = await openCheckout(second, guest, "FULL");
    expect([stripeSays(a.sessionId), stripeSays(b.sessionId)]).toEqual(["expired", "open"]);
    expect((await paymentsOf(first)).map((p) => p.state)).toEqual(["CANCELLED"]);

    // Back to the first: nothing says the code is used, and the second is the one that closes.
    const c = await openCheckout(first, guest, "FULL");
    expect([stripeSays(b.sessionId), stripeSays(c.sessionId)]).toEqual(["expired", "open"]);
    expect(outside.sessions.get(c.sessionId)!.amount_total).toBe(WITH_TEN_PERCENT);

    // Another code's checkout is no business of this one's.
    const other = await makeOffer(staff);
    await runUseCase(changeTripCode, { tripId: second, offerCode: other.code }, staff);
    await openCheckout(second, guest, "FULL");
    expect(stripeSays(c.sessionId)).toBe("open");
  });

  it("closes a first booking's checkout with another first-booking code", async () => {
    const { actor: staff } = await makeStaff();
    const one = await makeOffer(staff, { openTo: "FIRST_BOOKING" });
    const two = await makeOffer(staff, { openTo: "FIRST_BOOKING" });
    const { guest, first, second } = await twoQuotes(staff, [one.code, two.code]);
    const a = await openCheckout(first, guest, "FULL");
    const b = await openCheckout(second, guest, "FULL");
    expect([stripeSays(a.sessionId), stripeSays(b.sessionId)]).toEqual(["expired", "open"]);
  });

  it("opens no second checkout, however often they press, until Stripe closes the first", async () => {
    const { actor: staff } = await makeStaff();
    const { code } = await makeOffer(staff);
    const { guest, first, second } = await twoQuotes(staff, [code, code]);
    const { sessionId } = await openCheckout(first, guest, "FULL");
    const session = outside.sessions.get(sessionId)!;
    const status = { enumerable: true, configurable: true };
    // Stripe can't close it: it stays open whatever we ask.
    Object.defineProperty(session, "status", { ...status, get: () => "open", set: () => {} });
    for (let press = 1; press <= 2; press++) {
      await expect(pay(second, guest)).rejects.toThrow("couldn't be closed");
      const opened = (await paymentsOf(second)).filter((p) => p.stripeCheckoutSessionId !== null);
      expect(opened).toEqual([]);
    }

    Object.defineProperty(session, "status", { ...status, value: "open", writable: true });
    const b = await openCheckout(second, guest, "FULL");
    expect([stripeSays(sessionId), stripeSays(b.sessionId)]).toEqual(["expired", "open"]);
  });

  it("is kept by someone who backs out of one boat's checkout and picks another", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, { maxUses: 1 });
    const { actor: guest } = await makeGuest();
    const boats = [await makeBoat({ instantBook: true }), await makeBoat({ instantBook: true })];
    const left = await instantBook(guest, boats[0].boatId, code);
    const [abandoned] = await paymentsOf(left.tripId);

    const picked = await instantBook(guest, boats[1].boatId, code);
    expect((await tripRow(picked.tripId))!.offerId).toBe(offerId);
    expect(await totalOf(picked.tripId)).toBe(WITH_TEN_PERCENT);
    // The boat they left is free again, and its page at Stripe is closed.
    expect(stripeSays(abandoned.stripeCheckoutSessionId!)).toBe("expired");
    expect(await tripRow(left.tripId)).toBeNull();
    expect(await busyRowsOf(boats[0].boatId)).toEqual([]);

    const [{ stripeCheckoutSessionId }] = await paymentsOf(picked.tripId);
    payCheckoutSession(stripeCheckoutSessionId!);
    await fulfillCheckoutFlow(stripeCheckoutSessionId!, "return");
    expect(await counts(offerId)).toEqual({ used: 1, booked: 1 });
  });

  it.each([
    ["with one code", false],
    ["with two first-booking codes", true],
  ])("lets one of two opened at the same moment through, %s", async (_, twoCodes) => {
    const { actor: staff } = await makeStaff();
    const over: Partial<OfferFields> = twoCodes ? { openTo: "FIRST_BOOKING" } : {};
    const { code } = await makeOffer(staff, over);
    const other = twoCodes ? await makeOffer(staff, over) : { code };
    const { guest, first, second } = await twoQuotes(staff, [code, other.code]);
    await Promise.allSettled([pay(first, guest), pay(second, guest)]);
    const all = [...(await paymentsOf(first)), ...(await paymentsOf(second))];
    const payable = all.filter(
      (p) => p.stripeCheckoutSessionId && stripeSays(p.stripeCheckoutSessionId) === "open"
    );
    expect(payable).toHaveLength(1);
    expect(all.filter((p) => p.state === "PENDING").map((p) => p.id)).toEqual([payable[0].id]);
  });

  it("never deadlocks two at once with two first-booking codes: one waits, then finds itself closed", async () => {
    const { actor: staff } = await makeStaff();
    const one = await makeOffer(staff, { openTo: "FIRST_BOOKING" });
    const two = await makeOffer(staff, { openTo: "FIRST_BOOKING" });
    const { guest, first, second } = await twoQuotes(staff, [one.code, two.code]);
    const checkouts: { tripId: string; paymentId: string }[] = [];
    for (const tripId of [first, second]) {
      await ensureStripeCustomerFlow({ tripId });
      const input = { tripId, option: "FULL" as const, terms: TICKED };
      const { paymentId } = await runUseCase(prepareCheckout, input, guest);
      checkouts.push({ tripId, paymentId });
    }

    // Each has locked its own offer and waits for the payments when they're let go.
    const both = await whileHeld(
      (done) =>
        inTransaction(async (tx) => {
          for (const { paymentId } of checkouts) await lockPayment(tx, paymentId);
          await done();
        }),
      () => Promise.allSettled(checkouts.map(closeSameCodeCheckoutsFlow))
    );
    const results = both.status === "fulfilled" ? (both.value as PromiseSettledResult<void>[]) : [];
    const refused = results.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
    expect(results).toHaveLength(2);
    expect(refused).toEqual([expect.any(ConflictError)]);
    const states = [...(await paymentsOf(first)), ...(await paymentsOf(second))].map(
      (p) => p.state
    );
    expect(states.sort()).toEqual(["CANCELLED", "PENDING"]);
  });

  it("finds the other one paid a moment ago: that is booked, and this one's code comes off", async () => {
    const { actor: staff } = await makeStaff();
    const { code } = await makeOffer(staff);
    const { guest, first, second } = await twoQuotes(staff, [code, code]);
    const { sessionId } = await openCheckout(first, guest, "FULL");
    payCheckoutSession(sessionId); // and Stripe hasn't told us yet
    await expectCodeOff(pay(second, guest), second, {
      reason: "ALREADY_USED",
      because: `You've already used ${code}, so it came off.`,
    });
    expect((await tripRow(first))!.bookedAt).not.toBeNull();
    expect(await eventsOf(first, EVENT_TYPES.NOTE_ADDED)).toEqual([]);
  });

  it("warns staff and doesn't stop them; a payment that lands anyway is kept, with a note", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const { guest, first, second } = await twoQuotes(staff, [code, code]);
    const third = await makeRequest(staff, (await tripRow(first))!.customerId, {
      offerCode: code,
    });
    await sendIt(staff, third);
    const { sessionId } = await openCheckout(second, guest, "FULL");

    expect(await getSpentCode(db, second)).toBeNull();
    await payByHand(staff, first);
    const spent = { code, reason: "ALREADY_USED", tripRef: await refOf(first) };
    expect(await getSpentCode(db, second)).toEqual(spent);
    expect(await getSpentCode(db, third)).toEqual(spent);
    expect(await getSpentCode(db, first)).toBeNull(); // booked: it keeps its code

    // The guest pays the page they had open: booked as they paid it, and staff are told.
    payCheckoutSession(sessionId);
    await fulfillCheckoutFlow(sessionId, "webhook");
    expect(await tripRow(second)).toMatchObject({ bookedAt: expect.any(Date), offerId });
    expect(await totalOf(second)).toBe(WITH_TEN_PERCENT);
    expect(await eventsOf(second, EVENT_TYPES.NOTE_ADDED)).toMatchObject([
      { summary: `This guest already used ${code} on ${spent.tripRef}.` },
    ]);

    // Staff may take the money by hand at the price with the code.
    await payByHand(staff, third);
    expect((await tripRow(third))!.offerId).toBe(offerId);
  });

  it("never charges an amount the button didn't show", async () => {
    const { actor: staff } = await makeStaff();
    const { code } = await makeOffer(staff);
    const { guest, first } = await twoQuotes(staff, [code, code]);
    const press = (shownCents: number) =>
      startCheckoutFlow({ tripId: first, option: "FULL", terms: TICKED, shownCents }, guest);
    await expect(press(TOTAL_CENTS)).rejects.toMatchObject({
      violations: [{ code: "PRICE_CHANGED" }],
    });
    expect(await paymentsOf(first)).toEqual([]);
    await press(WITH_TEN_PERCENT);
    expect(await paymentsOf(first)).toMatchObject([{ amountCents: WITH_TEN_PERCENT }]);
  });
});

describe("two records of one person", () => {
  it("keeps the offers either was picked for", async () => {
    const { actor: staff } = await makeStaff();
    const [list, robin] = [await newGuest(), await newGuest()];
    const both = await makeOffer(staff, { openTo: "PICKED", pickedCustomerIds: [list, robin] });
    const one = await makeOffer(staff, { openTo: "PICKED", pickedCustomerIds: [list] });

    // Before the two are joined, the composer's price counts the one it would join.
    const ask = (guest: { customerId: string; joins?: string }) =>
      checkOffer(db, { code: one.code, charterCents: null, guest, now: new Date() });
    expect(await ask({ customerId: robin })).toMatchObject({ ok: false, reason: "NOT_VALID" });
    expect(await ask({ customerId: robin, joins: list })).toMatchObject({ ok: true });

    await inTransaction((tx) => moveOfferPicks(tx, list, robin));
    await inTransaction((tx) => moveOfferPicks(tx, list, robin)); // again changes nothing
    for (const { offerId } of [both, one]) {
      const picked = (await listOfferGuests(db, offerId)).map((g) => g.customerId);
      expect(picked.sort()).toEqual([list, robin].sort());
    }
    expect(await ask({ customerId: robin })).toMatchObject({ ok: true });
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
      fieldErrors: { maxUses: [expect.stringContaining("2 redemptions")] },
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
