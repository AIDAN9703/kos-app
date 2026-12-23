import { describe, expect, it } from "vitest";
import { offerEndsAt, offerStartsAt } from "../../domain/offer-rules";
import type { OfferPage } from "../../offer.types";
import {
  copyDraft,
  draftExample,
  draftOf,
  draftOffer,
  fieldsOf,
  firstWrong,
  leftToDo,
  newDraft,
  offerErrors,
  refusedFields,
  sameDeal,
  type OfferDraft,
} from "./offer-form-state";

const TODAY = "2026-12-22";
const NOW = new Date("2026-12-22T17:00:00Z"); // noon in Miami
const FEE = 399;
const ROBIN = {
  customerId: "00000000-0000-4000-8000-000000000001",
  name: "Robin Sample",
  email: "robin@example.com",
};

const draft = (change: Partial<OfferDraft>): OfferDraft => ({ ...newDraft(TODAY), ...change });
const holiday = draft({ percent: "10", code: "holiday" });

const saved: Pick<
  OfferPage,
  | "name"
  | "code"
  | "percentBps"
  | "amountCents"
  | "minCharterCents"
  | "openTo"
  | "startsAt"
  | "endsAt"
  | "maxUses"
  | "showOnSite"
  | "picked"
> = {
  name: "Big boats",
  code: "SAIL200",
  percentBps: null,
  amountCents: 20050,
  minCharterCents: 250000,
  openTo: "PICKED",
  startsAt: offerStartsAt("2026-12-01"),
  endsAt: offerEndsAt("2026-12-10"),
  maxUses: 20,
  showOnSite: true,
  picked: [ROBIN],
};

describe("what's missing", () => {
  it("names every empty field, in the form's order", () => {
    expect(leftToDo(newDraft(TODAY))).toBe("Missing: discount value, promo code");
    expect(leftToDo(draft({ openTo: "PICKED", limit: "" }))).toBe(
      "Missing: discount value, promo code, customers, total uses"
    );
    expect(leftToDo(draft({ discountType: "DOLLARS", code: "SAIL200" }))).toBe(
      "Missing: discount value, minimum charter price"
    );
  });

  it("asks for a discount and a code, and nothing else", () => {
    expect(leftToDo(holiday)).toBeNull();
    expect(offerErrors(holiday)).toEqual({});
    // Never the name: left blank, it's the code.
    expect(Object.keys(offerErrors(newDraft(TODAY))).sort()).toEqual(["code", "percentBps"]);
  });

  it("names the first wrong field once nothing is empty", () => {
    expect(leftToDo({ ...holiday, percent: "80", code: "abc" })).toBe("Check: discount value");
    expect(leftToDo({ ...holiday, percent: "80", code: "" })).toBe("Missing: promo code");
  });
});

describe("what's wrong", () => {
  it("takes 1 to 50 percent, and no more", () => {
    for (const percent of ["1", "7.5", "50", "12.25%"]) {
      expect(offerErrors({ ...holiday, percent })).toEqual({});
    }
    for (const percent of ["0", "0.5", "51", "ten", "7.123", "-5"]) {
      expect(offerErrors({ ...holiday, percent }).percentBps).toBeTruthy();
    }
  });

  it("needs a minimum charter price for a fixed amount", () => {
    const d = { ...holiday, discountType: "DOLLARS" as const, amount: "200" };
    expect(offerErrors(d)).toEqual({ minCharterCents: "Enter a minimum charter price." });
    // Nothing typed yet: the amount is what's missing, never a percentage.
    expect(Object.keys(offerErrors({ ...d, amount: "" })).sort()).toEqual([
      "amountCents",
      "minCharterCents",
    ]);
    expect(offerErrors({ ...d, minimum: "2,500" })).toEqual({});
  });

  it("says what a code can't have, and how long it is", () => {
    expect(offerErrors({ ...holiday, code: "holi-day" }).code).toBe(
      "Use only letters and numbers."
    );
    expect(offerErrors({ ...holiday, code: "abc" }).code).toBeTruthy();
    expect(offerErrors({ ...holiday, code: "A".repeat(21) }).code).toBeTruthy();
  });

  it("refuses an end date before the start, and half a use", () => {
    expect(offerErrors({ ...holiday, bookBy: "2026-12-21" }).bookBy).toBeTruthy();
    expect(offerErrors({ ...holiday, bookBy: TODAY })).toEqual({});
    expect(offerErrors({ ...holiday, limit: "2.5" }).maxUses).toBeTruthy();
    expect(offerErrors({ ...holiday, limit: "0" }).maxUses).toBeTruthy();
  });

  it("goes to the first wrong field in the form's order", () => {
    expect(firstWrong({})).toBeNull();
    expect(firstWrong({ name: "x", maxUses: "x", code: "x" })).toBe("code");
    expect(firstWrong({ bookBy: "x", openTo: "x", minCharterCents: "x" })).toBe("minCharterCents");
    expect(firstWrong({ startsOn: "x", bookBy: "x", maxUses: "x" })).toBe("maxUses");
  });
});

describe("what the server refused", () => {
  it("says one sentence about several fields once, at the first of them", () => {
    const onATrip = ["HOLIDAY has been used on a trip, so its terms can't be changed."];
    expect(
      refusedFields({ minCharterCents: onATrip, amountCents: onATrip, percentBps: onATrip })
    ).toEqual({ percentBps: onATrip[0] });
    expect(refusedFields({ code: ["Taken."], maxUses: ["Too low."] })).toEqual({
      code: "Taken.",
      maxUses: "Too low.",
    });
    expect(refusedFields({})).toEqual({});
  });
});

describe("what the form sends", () => {
  it("cleans the code and uses it as the name when none is given", () => {
    expect(fieldsOf(holiday)).toEqual({
      name: "HOLIDAY",
      code: "HOLIDAY",
      percentBps: 1000,
      amountCents: null,
      minCharterCents: null,
      openTo: "ANYONE",
      startsOn: TODAY,
      bookBy: null,
      maxUses: null,
      showOnSite: false,
      pickedCustomerIds: [],
    });
  });

  it("leaves out what a changed mind left behind", () => {
    const d = { ...holiday, amount: "200", minimum: "900", picked: [ROBIN] };
    expect(fieldsOf(d)).toMatchObject({
      percentBps: 1000,
      amountCents: null,
      minCharterCents: null,
      pickedCustomerIds: [],
    });
    expect(fieldsOf({ ...d, discountType: "DOLLARS", openTo: "PICKED" })).toMatchObject({
      percentBps: null,
      amountCents: 20000,
      minCharterCents: 90000,
      pickedCustomerIds: [ROBIN.customerId],
    });
  });
});

describe("an offer opened again", () => {
  it("sends back exactly what was saved when nothing is touched", () => {
    expect(fieldsOf(draftOf(saved))).toEqual({
      name: "Big boats",
      code: "SAIL200",
      percentBps: null,
      amountCents: 20050,
      minCharterCents: 250000,
      openTo: "PICKED",
      startsOn: "2026-12-01",
      bookBy: "2026-12-10",
      maxUses: 20,
      showOnSite: true,
      pickedCustomerIds: [ROBIN.customerId],
    });
    for (const percentBps of [100, 500, 750, 1000, 1225, 5000]) {
      const percent = { ...saved, percentBps, amountCents: null, minCharterCents: null };
      expect(fieldsOf(draftOf(percent)).percentBps).toBe(percentBps);
    }
  });

  it("copies the terms into a new one from today, without its code, name or a day that's gone", () => {
    const copy = copyDraft(saved, TODAY);
    expect(copy).toMatchObject({
      discountType: "DOLLARS",
      code: "",
      name: "",
      startsOn: TODAY,
      bookBy: null,
      limit: "20",
      picked: [ROBIN],
    });
    const later = {
      ...saved,
      startsAt: offerStartsAt("2026-12-26"),
      endsAt: offerEndsAt("2027-01-04"),
    };
    expect(copyDraft(later, TODAY)).toMatchObject({ startsOn: "2026-12-26", bookBy: "2027-01-04" });
  });

  it("knows a deal it hasn't touched, so saving its dates never asks about money again", () => {
    const d = draftOf(saved);
    expect(sameDeal({ ...d, bookBy: "2027-02-01", minimum: "2500.00" }, d)).toBe(true);
    expect(sameDeal({ ...d, amount: "300" }, d)).toBe(false);
  });
});

describe("the money example", () => {
  it("works out the usual charter, and waits for a deal that makes sense", () => {
    expect(draftExample(holiday, FEE)).toMatchObject({
      charterCents: 115_000,
      guestSavesCents: 11_500,
      aboutCents: 4_500,
    });
    expect(draftExample(newDraft(TODAY), FEE)).toBeNull();
    expect(draftExample(draft({ percent: "80" }), FEE)).toBeNull();
    expect(draftExample(draft({ discountType: "DOLLARS", amount: "abc" }), FEE)).toBeNull();
  });

  it("waits for a fixed amount's minimum, then works on a charter at least that big", () => {
    const amount = draft({ discountType: "DOLLARS", amount: "200" });
    for (const minimum of ["", "abc", "0"]) {
      expect(draftExample({ ...amount, minimum }, FEE), minimum).toBeNull();
    }
    expect(draftExample({ ...amount, minimum: "3,000" }, FEE)).toMatchObject({
      charterCents: 300_000,
      losesMoney: false,
    });
  });

  it("says when KOS loses money", () => {
    expect(draftExample(holiday, FEE)?.losesMoney).toBe(false);
    expect(draftExample({ ...holiday, percent: "20" }, FEE)?.losesMoney).toBe(true);
  });
});

describe("the Summary's offer", () => {
  it("fills in as the form does, and never shows a deal the form refuses", () => {
    expect(draftOffer(newDraft(TODAY), NOW)).toMatchObject({
      code: "",
      percentBps: null,
      amountCents: null,
      limitMissing: false,
      status: "LIVE",
      used: 0,
    });
    expect(draftOffer(holiday, NOW)).toMatchObject({ code: "HOLIDAY", percentBps: 1000 });
    expect(draftOffer({ ...holiday, percent: "80", limit: "x" }, NOW)).toMatchObject({
      percentBps: null,
      maxUses: null,
      limitMissing: true,
    });
  });

  it("says where the offer would stand", () => {
    expect(draftOffer({ ...holiday, startsOn: "2026-12-26" }, NOW).status).toBe("COMING_UP");
    const counts = { used: 5, turnedOff: false };
    expect(draftOffer({ ...holiday, limit: "5" }, NOW, counts).status).toBe("USED_UP");
    expect(draftOffer({ ...holiday, limit: "9" }, NOW, counts).status).toBe("LIVE");
    expect(draftOffer(holiday, NOW, { ...counts, turnedOff: true }).status).toBe("TURNED_OFF");
  });
});
