import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { boatRates, trips } from "@/database/schema";
import type { OfferFields } from "@/features/offers/offer.types";
import { createOffer, turnOffer } from "@/features/offers/use-cases";
import { startInstantBookFlow } from "@/features/payments/use-cases/start-instant-book.flow";
import { getLines } from "@/features/trips/queries/trip-lines.reads";
import type { GuestTripInput, PriceTripInput } from "@/features/trips/trip.types";
import { addTripBoat } from "@/features/trips/use-cases/add-trip-boat";
import { changeTripCode } from "@/features/trips/use-cases/change-trip-code";
import { dropTripBoat } from "@/features/trips/use-cases/drop-trip-boat";
import { priceTrip } from "@/features/trips/use-cases/price-trip";
import { requestToBook } from "@/features/trips/use-cases/request-to-book";
import { swapTripBoat } from "@/features/trips/use-cases/swap-trip-boat";
import { updateTripDetails } from "@/features/trips/use-cases/update-trip-details";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { teamToday } from "@/shared/domain/local-time";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
  assignToBroker,
  eventsOf,
  makeBoat,
  makeBroker,
  makeGuest,
  makeStaff,
  paymentsOf,
  TICKED,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * A trip's price with a code on it, through every way its lines are written. The limits and the
 * claim itself are test/db/offers.test.ts.
 */

/** $1,000 with 10% off, plus the 3.99% fee on the $900 left. */
const WITH_TEN_PERCENT = 93_591;

async function makeOffer(staff: StaffActor, over: Partial<OfferFields> = {}) {
  const code = unique("P").replace(/-/g, "").toUpperCase().slice(-20);
  const { offerId } = await runUseCase(
    createOffer,
    {
      name: "Test offer",
      code,
      percentBps: 1000,
      amountCents: null,
      minCharterCents: null,
      openTo: "ANYONE",
      startsOn: teamToday(new Date()),
      bookBy: null,
      maxUses: null,
      showOnSite: false,
      pickedCustomerIds: [],
      ...over,
    },
    staff
  );
  return { offerId, code };
}
/** $200 off a charter of $1,000 or more. */
const OFF_200 = { percentBps: null, amountCents: 20_000, minCharterCents: 100_000 };

/** A guest's request, as the booking page sends it. */
async function request(o: Partial<GuestTripInput> & { hours?: number; boatId?: string } = {}) {
  const { hours, boatId, ...input } = o;
  const guest = await makeGuest();
  return runUseCase(
    requestToBook,
    {
      boat: {
        boatId: boatId ?? (await makeBoat()).boatId,
        ...tripWindow(30, hours),
        guestCount: 4,
      },
      addOns: [],
      expectedTotalCents: TOTAL_CENTS,
      terms: TICKED,
      ...input,
    },
    guest.actor
  );
}

/** Each line as [kind, cents, is it the code's]. */
const linesOf = async (tripId: string, offerId: string | null = null) =>
  (await getLines(db, tripId)).map((l) => [
    l.kind,
    l.amountCents,
    l.offerId !== null && l.offerId === offerId,
  ]);

const price = (staff: StaffActor, tripId: string, input: Partial<PriceTripInput> = {}) =>
  runUseCase(priceTrip, { tripId, boats: [], addOns: [], ...input }, staff);

const codesOf = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(RuleError);
  return (error as RuleError).violations.map((v) => v.code);
};

describe("a guest's booking", () => {
  it("without a code is what it always was: nothing on the trip or its lines", async () => {
    const { tripId } = await request();
    expect((await tripRow(tripId))!.offerId).toBeNull();
    expect(await linesOf(tripId)).toEqual([
      ["CHARTER", 100_000, false],
      ["SERVICE_FEE", 3_990, false],
    ]);
    expect((await getLines(db, tripId)).every((l) => l.offerId === null)).toBe(true);
  });

  it("with a code has its line, the total they were shown, and the code on the trip", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const { tripId } = await request({ offerCode: code, expectedTotalCents: WITH_TEN_PERCENT });
    expect((await tripRow(tripId))!.offerId).toBe(offerId);
    expect(await linesOf(tripId, offerId)).toEqual([
      ["CHARTER", 100_000, false],
      ["DISCOUNT", -10_000, true],
      ["SERVICE_FEE", 3_591, false],
    ]);
    const [priced] = await eventsOf(tripId, EVENT_TYPES.PRICED);
    expect(priced.data).toMatchObject({ offer: { added: code, removed: null } });
  });

  it("writes nothing at a total they weren't shown, or with a code that doesn't work", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    expect(await codesOf(request({ offerCode: code }))).toEqual(["PRICE_CHANGED"]);
    expect(await codesOf(request({ expectedTotalCents: TOTAL_CENTS - 1 }))).toEqual([
      "PRICE_CHANGED",
    ]);
    await runUseCase(turnOffer, { offerId, on: false }, staff);
    expect(
      await codesOf(request({ offerCode: code, expectedTotalCents: WITH_TEN_PERCENT }))
    ).toEqual(["OFFER_NOT_VALID"]);
    expect(await db.select().from(trips).where(eq(trips.offerId, offerId))).toEqual([]);
  });

  it("opens an Instant Book checkout for the price with the code", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const { boatId } = await makeBoat({ instantBook: true });
    const started = await startInstantBookFlow(
      {
        boat: { boatId, ...tripWindow(31), guestCount: 4 },
        addOns: [],
        offerCode: code,
        expectedTotalCents: WITH_TEN_PERCENT,
        option: "FULL",
        terms: TICKED,
      },
      (await makeGuest()).actor
    );
    expect((await tripRow(started.tripId))!.offerId).toBe(offerId);
    expect((await paymentsOf(started.tripId)).map((p) => p.amountCents)).toEqual([
      WITH_TEN_PERCENT,
    ]);
  });
});

describe("a request on a length with no rate", () => {
  it("keeps the code, and warns staff who price it under the minimum", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, OFF_200);
    const { tripId } = await request({ hours: 5, offerCode: code, expectedTotalCents: 0 });
    expect((await tripRow(tripId))!.offerId).toBe(offerId);
    expect(await linesOf(tripId)).toEqual([]);

    const [boat] = await tripBoatsOf(tripId);
    const boats = [{ tripBoatId: boat.id, charterUnitCents: 80_000 }];
    expect(await codesOf(price(staff, tripId, { boats }))).toEqual(["OFFER_MINIMUM"]);
    expect(await linesOf(tripId)).toEqual([]);

    await price(staff, tripId, { boats, acknowledgeWarnings: true });
    expect(await linesOf(tripId, offerId)).toEqual([
      ["CHARTER", 80_000, false],
      ["DISCOUNT", -20_000, true],
      ["SERVICE_FEE", 2_394, false],
    ]);
    // Asked once: the next save of the same charter goes through.
    await price(staff, tripId);
  });
});

describe("the code changed by itself", () => {
  const changeCode = (staff: StaffActor, tripId: string, offerCode: string | null) =>
    runUseCase(changeTripCode, { tripId, offerCode }, staff);

  it("comes off and goes on a request nobody has priced, with no price made up", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, OFF_200);
    const { tripId } = await request({ hours: 5, offerCode: code, expectedTotalCents: 0 });

    await changeCode(staff, tripId, null);
    expect((await tripRow(tripId))!.offerId).toBeNull();
    await changeCode(staff, tripId, code);
    expect((await tripRow(tripId))!.offerId).toBe(offerId);
    expect(await linesOf(tripId)).toEqual([]);
    expect((await eventsOf(tripId, EVENT_TYPES.DETAILS_CHANGED)).map((e) => e.summary)).toEqual([
      `Code: ${code} taken off`,
      `Code: ${code} added`,
    ]);
  });

  it("works the price out again on a trip that has one", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const { tripId } = await request();
    await changeCode(staff, tripId, code);
    expect(await linesOf(tripId, offerId)).toEqual([
      ["CHARTER", 100_000, false],
      ["DISCOUNT", -10_000, true],
      ["SERVICE_FEE", 3_591, false],
    ]);
  });
});

describe("staff reprices", () => {
  it("put a code on, keep it after the offer is off, and take it off", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const { tripId } = await request();

    await price(staff, tripId, { offerCode: code.toLowerCase() });
    expect((await tripRow(tripId))!.offerId).toBe(offerId);
    await runUseCase(turnOffer, { offerId, on: false }, staff);

    const [boat] = await tripBoatsOf(tripId);
    await price(staff, tripId, {
      boats: [{ tripBoatId: boat.id, charterUnitCents: 150_000 }],
      discountCents: 5_000,
    });
    expect(await linesOf(tripId, offerId)).toEqual([
      ["CHARTER", 150_000, false],
      ["DISCOUNT", -15_000, true],
      ["DISCOUNT", -5_000, false],
      ["SERVICE_FEE", 5_187, false],
    ]);

    await price(staff, tripId, { offerCode: null });
    expect((await tripRow(tripId))!.offerId).toBeNull();
    expect(await linesOf(tripId)).toEqual([
      ["CHARTER", 150_000, false],
      ["DISCOUNT", -5_000, false],
      ["SERVICE_FEE", 5_786, false],
    ]);
  });

  it("let whoever may price a trip use a code, but not give a discount by hand", async () => {
    const { actor: staff } = await makeStaff();
    const { actor: operations } = await makeStaff(["ops"]);
    const { offerId, code } = await makeOffer(staff);
    const { tripId } = await request();
    await price(operations, tripId, { offerCode: code });
    expect((await tripRow(tripId))!.offerId).toBe(offerId);
    await expect(price(operations, tripId, { discountCents: 100 })).rejects.toBeInstanceOf(
      AccessDenied
    );
  });
});

describe("a broker reprices", () => {
  it("keeps the code KOS put on the trip, and can't take it off or change it", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const { tripId } = await request();
    await price(staff, tripId, { offerCode: code });
    const broker = await makeBroker();
    await assignToBroker(tripId, broker.brokerId); // a trip with a code that became theirs

    await price(broker.actor, tripId);
    await price(broker.actor, tripId, { offerCode: code });
    for (const offerCode of [null, "SAIL200"]) {
      for (const change of [
        () => price(broker.actor, tripId, { offerCode }),
        () => runUseCase(changeTripCode, { tripId, offerCode }, broker.actor),
      ]) {
        const [refused] = await Promise.allSettled([change()]);
        const error = refused.status === "rejected" ? refused.reason : null;
        expect(error).toBeInstanceOf(AccessDenied);
        expect(error.message).toBe("Only the KOS team can change a trip's code.");
      }
    }
    expect((await tripRow(tripId))!.offerId).toBe(offerId);
    expect(await linesOf(tripId, offerId)).toContainEqual(["DISCOUNT", -10_000, true]);
    await price(staff, tripId, { offerCode: null });
    expect((await tripRow(tripId))!.offerId).toBeNull();
  });
});

describe("changes to the boats", () => {
  it("work the code out again on the charter each time: swap, add, drop, a new source", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const { tripId } = await request({ offerCode: code, expectedTotalCents: WITH_TEN_PERCENT });
    const codeLine = async () =>
      (await getLines(db, tripId)).filter((l) => l.offerId === offerId).map((l) => l.amountCents);

    const cheaper = await makeBoat();
    await db
      .update(boatRates)
      .set({ guestPriceCents: 80_000 })
      .where(eq(boatRates.boatId, cheaper.boatId));
    const [first] = await tripBoatsOf(tripId);
    await runUseCase(
      swapTripBoat,
      { tripBoatId: first.id, boatId: cheaper.boatId, reprice: true },
      staff
    );
    expect(await codeLine()).toEqual([-8_000]);

    const { tripBoatId } = await runUseCase(
      addTripBoat,
      { tripId, boat: { boatId: (await makeBoat()).boatId, ...tripWindow(30), guestCount: 4 } },
      staff
    );
    expect(await codeLine()).toEqual([-18_000]);

    await runUseCase(dropTripBoat, { tripBoatId, reason: "One boat is enough" }, staff);
    expect(await codeLine()).toEqual([-8_000]);

    // A booking site's trip has no service fee: a redraft, after a warning about the code.
    const move = { tripId, source: "BOATSETTER" } as const;
    expect(await codesOf(runUseCase(updateTripDetails, move, staff))).toEqual(["OFFER_SOURCE"]);
    await runUseCase(updateTripDetails, { ...move, acknowledgeWarnings: true }, staff);
    expect(await linesOf(tripId, offerId)).toEqual([
      ["CHARTER", 80_000, false],
      ["DISCOUNT", -8_000, true],
    ]);
  });

  it("warn when a swap goes under the code's minimum, and change nothing until it's accepted", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, OFF_200);
    // $800 and the fee.
    const { tripId } = await request({ offerCode: code, expectedTotalCents: 83_192 });
    const cheaper = await makeBoat();
    await db
      .update(boatRates)
      .set({ guestPriceCents: 80_000 })
      .where(eq(boatRates.boatId, cheaper.boatId));
    const [boat] = await tripBoatsOf(tripId);
    const swap = { tripBoatId: boat.id, boatId: cheaper.boatId, reprice: true };
    expect(await codesOf(runUseCase(swapTripBoat, swap, staff))).toEqual(["OFFER_MINIMUM"]);
    expect((await tripBoatsOf(tripId))[0].boatId).toBe(boat.boatId);

    await runUseCase(swapTripBoat, { ...swap, acknowledgeWarnings: true }, staff);
    expect(await linesOf(tripId, offerId)).toEqual([
      ["CHARTER", 80_000, false],
      ["DISCOUNT", -20_000, true],
      ["SERVICE_FEE", 2_394, false],
    ]);
  });
});
