import { describe, expect, it } from "vitest";
import { draftLines } from "@/features/trips/domain/pricing";
import { tripTotalCents } from "@/shared/money/lines";
import type { OfferFacts, OfferProblemReason, OfferTerms } from "../offer.types";
import {
  bookByDay,
  changedLockedTerms,
  cleanOfferCode,
  dealWords,
  FIRST_BOOKING_NOTE,
  OFFER_CODE,
  offerCents,
  offerChangeRefusal,
  offerDayWords,
  offerEndsAt,
  offerExample,
  offerLineLabel,
  offerMinimumWarning,
  offerNote,
  offerProblem,
  offerSiteWords,
  offerStartsAt,
  offerStatus,
  offerViolation,
  overLimitNote,
  staffProblemWords,
  termsOf,
  tripTakesCodes,
} from "./offer-rules";

const NOW = new Date("2026-12-22T17:00:00Z"); // noon in Miami
const FEE = 399;

type Offer = NonNullable<OfferFacts["offer"]>;
const holiday: Offer = {
  openTo: "ANYONE",
  startsAt: offerStartsAt("2026-12-20"),
  endsAt: offerEndsAt("2027-01-04"),
  maxUses: null,
  turnedOffAt: null,
  minCharterCents: null,
};
const newGuest = { usedIt: false, bookedBefore: false, picked: false };

const ask = (offer: Partial<Offer> | null, f: Partial<Omit<OfferFacts, "offer">> = {}) =>
  offerProblem({
    offer: offer === null ? null : { ...holiday, ...offer },
    used: 0,
    guest: newGuest,
    takesCodes: true,
    charterCents: 115_000,
    now: NOW,
    ...f,
  });

const terms = (t: Partial<OfferTerms> = {}): OfferTerms => ({
  offerId: "offer-1",
  code: "HOLIDAY",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  ...t,
});
const amount = (amountCents: number, minCharterCents: number) =>
  terms({ code: "SAIL200", percentBps: null, amountCents, minCharterCents });

describe("the code", () => {
  it("is stored in capitals with no spaces, however it's typed", () => {
    expect(cleanOfferCode(" holi day\n")).toBe("HOLIDAY");
    expect(cleanOfferCode("")).toBe("");
  });

  it("is 4 to 20 letters and numbers", () => {
    for (const ok of ["SAIL", "HOLIDAY10", "2027", "A".repeat(20)])
      expect(OFFER_CODE.test(ok)).toBe(true);
    for (const bad of ["SEA", "A".repeat(21), "holiday", "HOLI-DAY", "HOLI DAY", "HOLIDAY\n", ""])
      expect(OFFER_CODE.test(bad)).toBe(false);
  });
});

describe("its days", () => {
  it("run from midnight to the last second, on the team's clock", () => {
    expect(offerStartsAt("2026-12-20").toISOString()).toBe("2026-12-20T05:00:00.000Z");
    expect(offerEndsAt("2027-01-04").toISOString()).toBe("2027-01-05T04:59:59.000Z");
    expect(bookByDay(offerEndsAt("2027-01-04"))).toBe("2027-01-04");
    // One day only: it still ends after it starts (CHECK offer_dates).
    expect(offerEndsAt("2026-12-24") > offerStartsAt("2026-12-24")).toBe(true);
  });

  it("are said without the year, unless they're more than half a year away", () => {
    expect(offerDayWords(offerEndsAt("2027-01-04"), NOW)).toBe("Jan 4");
    expect(offerDayWords(offerEndsAt("2026-12-01"), NOW)).toBe("Dec 1");
    expect(offerDayWords(offerEndsAt("2027-12-24"), NOW)).toBe("Dec 24, 2027");
    expect(offerDayWords(offerEndsAt("2026-01-04"), NOW)).toBe("Jan 4, 2026");
  });
});

describe("offerCents", () => {
  it("takes a percent of the charter, half a cent rounded up", () => {
    expect(offerCents(terms(), 115_000)).toBe(11_500);
    expect(offerCents(terms({ percentBps: 1250 }), 99_996)).toBe(12_500); // 12499.5
    expect(offerCents(terms({ percentBps: 100 }), 40)).toBe(0); // 0.4
  });

  it("takes an amount, never more than the charter", () => {
    expect(offerCents(amount(20_000, 200_000), 200_000)).toBe(20_000);
    expect(offerCents(amount(20_000, 200_000), 15_000)).toBe(15_000);
    expect(offerCents(amount(20_000, 200_000), 0)).toBe(0);
  });

  it("refuses a charter that isn't whole cents, 0 or more", () => {
    expect(() => offerCents(terms(), -1)).toThrow(RangeError);
    expect(() => offerCents(terms(), 10.5)).toThrow(RangeError);
  });
});

describe("its words", () => {
  it("say what it takes off", () => {
    expect(dealWords(terms())).toBe("10% off");
    expect(dealWords(terms({ percentBps: 1250 }))).toBe("12.5% off");
    expect(dealWords(amount(20_000, 200_000))).toBe("$200 off");
    expect(offerLineLabel(terms())).toBe("HOLIDAY: 10% off the charter");
    expect(offerLineLabel(amount(20_000, 200_000))).toBe("SAIL200: $200 off the charter");
  });

  it("make the website's line", () => {
    const site = { ...terms(), openTo: "ANYONE" as const, endsAt: holiday.endsAt };
    expect(offerSiteWords(site, NOW)).toBe("HOLIDAY: 10% off your charter. Book by Jan 4.");
    expect(offerSiteWords({ ...site, endsAt: null }, NOW)).toBe("HOLIDAY: 10% off your charter.");
    expect(
      offerSiteWords({ ...amount(20_000, 200_000), openTo: "FIRST_BOOKING", endsAt: null }, NOW)
    ).toBe("SAIL200: $200 off your charter of $2,000 or more, on a first booking.");
  });

  it("come from the offer's own terms", () => {
    expect(
      termsOf({
        id: "offer-1",
        code: "HOLIDAY",
        percentBps: 1000,
        amountCents: null,
        minCharterCents: null,
      })
    ).toEqual(terms());
  });
});

describe("tripTakesCodes", () => {
  const own = { customerBrokerId: null, assignedToBroker: false, source: "WEBSITE" } as const;

  it("takes one on KOS's own trips, wherever they came from", () => {
    expect(tripTakesCodes(own)).toBe(true);
    expect(tripTakesCodes({ ...own, source: "PHONE" })).toBe(true);
  });

  it("refuses a broker's client, a broker's trip and a booking site's", () => {
    expect(tripTakesCodes({ ...own, customerBrokerId: "broker-1" })).toBe(false);
    expect(tripTakesCodes({ ...own, assignedToBroker: true })).toBe(false);
    for (const source of ["BROKER", "BOATSETTER", "GETMYBOAT", "BACH"] as const) {
      expect(tripTakesCodes({ ...own, source })).toBe(false);
    }
  });
});

describe("offerProblem", () => {
  const NOT_VALID = { reason: "NOT_VALID", message: "That code isn't valid." };

  it("finds nothing wrong with a code that works", () => {
    expect(ask({})).toBeNull();
    expect(ask({ endsAt: null, maxUses: 1 })).toBeNull();
    expect(ask({}, { guest: null })).toBeNull();
  });

  it("gives one answer for unknown, off, not started and not picked", () => {
    expect(ask(null)).toEqual(NOT_VALID);
    expect(ask({ turnedOffAt: NOW })).toEqual(NOT_VALID);
    expect(ask({ startsAt: offerStartsAt("2026-12-23") })).toEqual(NOT_VALID);
    expect(ask({ openTo: "PICKED" })).toEqual(NOT_VALID);
  });

  it("gives that answer first, so a code that isn't theirs gives nothing else away", () => {
    const over = { endsAt: offerEndsAt("2026-12-21"), maxUses: 1 };
    expect(ask({ ...over, openTo: "PICKED" }, { used: 1 })).toEqual(NOT_VALID);
    expect(ask({ ...over, turnedOffAt: NOW }, { used: 1 })).toEqual(NOT_VALID);
  });

  it("asks a signed-out guest to sign in for a picked-guests code", () => {
    expect(ask({ openTo: "PICKED" }, { guest: null })).toEqual({
      reason: "SIGN_IN",
      message: "Sign in to use this code.",
    });
    expect(ask({ openTo: "PICKED", turnedOffAt: NOW }, { guest: null })).toEqual(NOT_VALID);
    expect(ask({ openTo: "PICKED" }, { guest: { ...newGuest, picked: true } })).toBeNull();
  });

  it("works through the last second of its Book by day", () => {
    expect(ask({}, { now: new Date("2027-01-05T04:59:59Z") })).toBeNull();
    expect(ask({}, { now: new Date("2027-01-05T05:00:00Z") })).toEqual({
      reason: "ENDED",
      message: "That code ended on Jan 4.",
    });
  });

  it("stops at its limit", () => {
    expect(ask({ maxUses: 2 }, { used: 1 })).toBeNull();
    const usedUp = { reason: "USED_UP", message: "That code has been used up." };
    expect(ask({ maxUses: 2 }, { used: 2 })).toEqual(usedUp);
    expect(ask({ maxUses: 2 }, { used: 3 })).toEqual(usedUp);
    expect(ask({ maxUses: null }, { used: 900 })).toBeNull();
  });

  it("works once for each guest", () => {
    const usedIt = { reason: "ALREADY_USED", message: "You've already used that code." };
    expect(ask({}, { guest: { ...newGuest, usedIt: true, bookedBefore: true } })).toEqual(usedIt);
    // Said over "used up" to the guest who used it.
    expect(ask({ maxUses: 1 }, { used: 1, guest: { ...newGuest, usedIt: true } })).toEqual(usedIt);
  });

  it("holds a first-booking code to a first booking", () => {
    const first = { openTo: "FIRST_BOOKING" } as const;
    expect(ask(first)).toBeNull();
    expect(ask(first, { guest: { ...newGuest, bookedBefore: true } })).toEqual({
      reason: "NOT_FIRST_BOOKING",
      message: "That code is for a first booking.",
    });
    expect(ask({}, { guest: { ...newGuest, bookedBefore: true } })).toBeNull();
    // Signed out, the price shows with a note, and the booking checks it.
    expect(ask(first, { guest: null })).toBeNull();
    expect(offerNote(first, null)).toBe(FIRST_BOOKING_NOTE);
    expect(offerNote(first, newGuest)).toBeNull();
    expect(offerNote({ openTo: "ANYONE" }, null)).toBeNull();
  });

  it("holds an amount to its smallest charter, once there is a price", () => {
    const sail = { minCharterCents: 200_000 };
    expect(ask(sail, { charterCents: 200_000 })).toBeNull();
    expect(ask(sail, { charterCents: 199_999 })).toEqual({
      reason: "UNDER_MINIMUM",
      message: "That code is for charters of $2,000 or more.",
    });
    expect(ask(sail, { charterCents: null })).toBeNull();
  });

  it("refuses the trip before it says anything about the code", () => {
    const refused = { reason: "NOT_ON_THIS_TRIP", message: "Codes can't be used on this trip." };
    expect(ask({}, { takesCodes: false })).toEqual(refused);
    expect(ask(null, { takesCodes: false })).toEqual(refused);
  });

  it("becomes a hard refusal, in the guest's words or in others", () => {
    const usedUp = { reason: "USED_UP" as const, message: "That code has been used up." };
    expect(offerViolation(usedUp)).toEqual({
      code: "OFFER_USED_UP",
      message: "That code has been used up.",
      hard: true,
    });
    expect(offerViolation(usedUp, "No.").message).toBe("No.");
  });

  it("speaks to staff about the guest, not to them", () => {
    const said = (reason: OfferProblemReason, message = "") =>
      staffProblemWords({ reason, message }, "Robin");
    expect(said("ALREADY_USED", "You've already used that code.")).toBe(
      "That code was already used by Robin."
    );
    expect(said("NOT_FIRST_BOOKING")).toBe(
      "That code is for a first booking, and this isn't Robin's first."
    );
    expect(said("NOT_ON_THIS_TRIP")).toMatch(/broker/);
    expect(said("NOT_VALID", "That code isn't valid.")).toBe("That code isn't valid.");
  });
});

describe("a code already on a trip", () => {
  it("changes only while the trip is Requested or Quoted, with no money in", () => {
    for (const stage of ["REQUESTED", "QUOTED"] as const) {
      expect(offerChangeRefusal({ stage, paid: false })).toBeNull();
      expect(offerChangeRefusal({ stage, paid: true })).toMatchObject({
        code: "OFFER_PAID",
        hard: true,
      });
    }
    for (const stage of ["RESERVED", "CONFIRMED", "COMPLETED", "LOST", "CANCELLED"] as const) {
      expect(offerChangeRefusal({ stage, paid: false })).toMatchObject({
        code: "OFFER_STAGE",
        hard: true,
      });
    }
  });

  it("warns staff when the charter is under its minimum, and never refuses", () => {
    expect(offerMinimumWarning(amount(20_000, 200_000), 150_050)).toEqual({
      code: "OFFER_MINIMUM",
      message:
        "SAIL200 is for charters of $2,000 or more, and this one is $1,500.50. The code still comes off.",
      hard: false,
    });
    expect(offerMinimumWarning(amount(20_000, 200_000), 200_000)).toBeNull();
    expect(offerMinimumWarning(terms(), 1)).toBeNull();
  });

  it("notes a limit that a reopened trip went past", () => {
    expect(overLimitNote({ code: "HOLIDAY", used: 51, maxUses: 50 })).toBe(
      "HOLIDAY is past its limit: used on 51 trips, and the limit is 50."
    );
    expect(overLimitNote({ code: "HOLIDAY", used: 50, maxUses: 50 })).toBeNull();
    expect(overLimitNote({ code: "HOLIDAY", used: 900, maxUses: null })).toBeNull();
  });
});

describe("the offer itself", () => {
  it("names the locked terms an edit would change", () => {
    const was = { ...terms(), openTo: "ANYONE" as const };
    expect(changedLockedTerms(was, { ...was })).toEqual([]);
    expect(
      changedLockedTerms(was, { ...was, code: "NEWYEAR", percentBps: 500, openTo: "PICKED" })
    ).toEqual(["code", "percentBps", "openTo"]);
    expect(
      changedLockedTerms(was, {
        ...was,
        percentBps: null,
        amountCents: 20_000,
        minCharterCents: 200_000,
      })
    ).toEqual(["percentBps", "amountCents", "minCharterCents"]);
  });

  it("stands where its dates, limit and switch put it", () => {
    const at = (o: Partial<Offer>, used = 0) => offerStatus({ ...holiday, ...o }, used, NOW);
    expect(at({})).toBe("LIVE");
    expect(at({ startsAt: offerStartsAt("2026-12-26") })).toBe("COMING_UP");
    expect(at({ endsAt: offerEndsAt("2026-12-21") })).toBe("ENDED");
    expect(at({ maxUses: 3 }, 3)).toBe("USED_UP");
    expect(at({ maxUses: 3 }, 2)).toBe("LIVE");
    expect(at({ turnedOffAt: NOW, endsAt: offerEndsAt("2026-12-21") }, 5)).toBe("TURNED_OFF");
  });

  it("is live exactly when a new guest's code works", () => {
    for (const o of [
      {},
      { startsAt: offerStartsAt("2026-12-26") },
      { endsAt: offerEndsAt("2026-12-21") },
      { maxUses: 1 },
      { turnedOffAt: NOW },
    ]) {
      const live = offerStatus({ ...holiday, ...o }, 1, NOW) === "LIVE";
      expect(ask(o, { used: 1 }) === null).toBe(live);
    }
  });
});

describe("offerExample", () => {
  it("shows what 10% off a $1,150 charter leaves after card fees", () => {
    // Guest: 1,035.00 + 3.99% (41.30) = 1,076.30. Owner 1,000.00. Card 31.21 + 0.30.
    expect(offerExample(terms(), FEE)).toEqual({
      charterCents: 115_000,
      guestSavesCents: 11_500,
      kosKeepsCents: 4_479,
      losesMoney: false,
      sentence: "On a $1,150 charter the guest saves $115 and KOS keeps about $45.",
    });
  });

  it("says when KOS loses money", () => {
    // 15%: 977.50 + 39.00 = 1,016.50, less 1,000.00 and 29.78.
    expect(offerExample(terms({ percentBps: 1500 }), FEE)).toMatchObject({
      kosKeepsCents: -1_328,
      losesMoney: true,
      sentence: "On a $1,150 charter the guest saves $172.50 and KOS loses about $13.",
    });
  });

  it("never rounds a loss away", () => {
    // The first percent, a basis point at a time, that loses anything: a few cents.
    const nearly = [...Array(4_901).keys()]
      .map((i) => offerExample(terms({ percentBps: 100 + i }), FEE))
      .find((e) => e.losesMoney)!;
    expect(nearly.kosKeepsCents).toBeGreaterThan(-50);
    expect(nearly.sentence).toMatch(/KOS loses about \$1\.$/);
  });

  it("works an amount on $1,150 too, or on its minimum when that's more", () => {
    expect(offerExample(amount(10_000, 100_000), FEE)).toMatchObject({
      charterCents: 115_000,
      guestSavesCents: 10_000,
    });
    expect(offerExample(amount(20_000, 200_000), FEE)).toMatchObject({
      charterCents: 200_000,
      guestSavesCents: 20_000,
      sentence: expect.stringMatching(/^On a \$2,000 charter the guest saves \$200 and KOS keeps/),
    });
  });

  it("charges the guest what a booking would", () => {
    for (const deal of [terms(), terms({ percentBps: 725 }), amount(20_000, 200_000)]) {
      const e = offerExample(deal, FEE);
      const lines = draftLines({
        boats: [
          {
            tripBoatId: "tb1",
            boatName: "Sea Ray",
            charter: { unitCents: e.charterCents, quantity: 1, rateId: null },
            cleaningCents: null,
          },
        ],
        addOns: [],
        offer: deal,
        discountCents: 0,
        other: [],
        tax: [],
        serviceFeeBps: FEE,
      }).map((l) => ({ kind: l.kind, amountCents: l.unitCents * l.quantity }));
      const guestPays = tripTotalCents(lines);
      const owner = Math.floor((e.charterCents * 100) / 115);
      expect(e.kosKeepsCents).toBe(guestPays - owner - (Math.round(guestPays * 0.029) + 30));
    }
  });
});
