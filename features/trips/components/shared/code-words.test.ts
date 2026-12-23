import { describe, expect, it } from "vitest";

import type { OfferTerms } from "@/features/offers/offer.types";
import { codeWaitsWords, codeWorksWords } from "./code-words";

describe("what the Code box tells staff", () => {
  it("says who it was checked for and what it takes off", () => {
    expect(codeWorksWords("Robin", 11_500, "ANYONE")).toBe(
      "Works for Robin: takes $115.00 off the charter."
    );
    expect(codeWorksWords("the guest", 0, null)).toBe(
      "Works for the guest: comes off once the charter has a price."
    );
  });

  it("says who the offer is for when it isn't anyone", () => {
    expect(codeWorksWords("Robin", 11_500, "PICKED")).toMatch(/ Picked guests only\.$/);
    expect(codeWorksWords("Robin", 11_500, "FIRST_BOOKING")).toMatch(/ First bookings only\.$/);
  });

  it("says a trip has a code before it has a price", () => {
    const terms = { code: "HOLIDAY", percentBps: 1000, amountCents: null } as OfferTerms;
    expect(codeWaitsWords(terms)).toBe(
      "HOLIDAY is on it: 10% off the charter once it has a price."
    );
  });
});
