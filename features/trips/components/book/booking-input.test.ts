import { describe, expect, it } from "vitest";

import { OFFER_PROBLEM_REASONS } from "@/features/offers/offer.types";
import type { BoatQuote } from "@/features/trips/my-trips.types";
import { guestTripSchema } from "@/features/trips/trip.validation";
import { bookingInput, checkedCodeWords, codeToRetry, pickedAddOns } from "./booking-input";

const COOLER = "22222222-2222-4222-8222-222222222222";

const quote = (over: Partial<BoatQuote> = {}): BoatQuote => ({
  boatId: "11111111-1111-4111-8111-111111111111",
  startsAt: new Date("2026-11-07T15:00:00Z"),
  endsAt: new Date("2026-11-07T19:00:00Z"),
  timezone: "America/New_York",
  guestCount: 10,
  priced: true,
  lines: [],
  totalCents: 119_588,
  available: true,
  instantBook: true,
  problems: [],
  offer: null,
  ...over,
});
const form = { quantities: {}, occasion: " ", notes: "", smsConsent: false, agreed: true };

describe("what the booking button sends", () => {
  it("is taken by the booking door, with the total that's on the page", () => {
    const sent = guestTripSchema.parse(bookingInput(quote(), form));
    expect(sent.expectedTotalCents).toBe(119_588);
    expect(sent.offerCode ?? null).toBeNull();
    expect(sent.occasion).toBeNull();
  });

  it("sends the code that's on the price", () => {
    const on = quote({ offer: { ok: true, code: "HOLIDAY", savesCents: 11_500, note: null } });
    expect(guestTripSchema.parse(bookingInput(on, form)).offerCode).toBe("HOLIDAY");
  });

  it("never sends a code that was refused: it would refuse the booking", () => {
    const refused = quote({
      offer: { ok: false, code: "HOLIDAY", reason: "ENDED", message: "That code ended on Jan 4." },
    });
    expect(bookingInput(refused, form).offerCode).toBeNull();
  });

  it("sends 0 for a length with no price yet, and keeps the code", () => {
    const unpriced = quote({
      priced: false,
      totalCents: 0,
      offer: { ok: true, code: "HOLIDAY", savesCents: 0, note: null },
    });
    expect(guestTripSchema.parse(bookingInput(unpriced, form))).toMatchObject({
      expectedTotalCents: 0,
      offerCode: "HOLIDAY",
    });
  });

  it("leaves out the add-ons nobody wants", () => {
    expect(pickedAddOns({ [COOLER]: 2, other: 0 })).toEqual([{ addOnId: COOLER, quantity: 2 }]);
  });
});

describe("a refused code, once they've signed in", () => {
  it("is asked about again only when knowing who they are can change the answer", () => {
    const again = OFFER_PROBLEM_REASONS.filter(
      (reason) => codeToRetry({ ok: false, code: "HOLIDAY", reason, message: "" }) === "HOLIDAY"
    );
    // USED_UP: the last use may be on their own open request, which never keeps them from the code.
    expect(again).toEqual(["SIGN_IN", "USED_UP"]);
    expect(codeToRetry(null)).toBeNull();
  });
});

describe("a press that only checked the code in the box", () => {
  it("says why a code doesn't work, and never that the price is new", () => {
    const offer = {
      ok: false as const,
      code: "SUMMER",
      reason: "NOT_VALID" as const,
      message: "That code isn't valid.",
    };
    expect(checkedCodeWords(quote({ offer }))).toBe(
      "That code isn't valid. Nothing was booked. Press again to book without it."
    );
  });

  it("says the new price for one that works", () => {
    const offer = { ok: true as const, code: "HOLIDAY", savesCents: 11_500, note: null };
    expect(checkedCodeWords(quote({ offer, totalCents: 107_629 }))).toBe(
      "Nothing was booked. It's now $1,076.29: check the price, then press again."
    );
  });
});
