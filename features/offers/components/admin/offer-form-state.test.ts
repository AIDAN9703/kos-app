import { describe, expect, it } from "vitest";
import { offerEndsAt, offerStartsAt } from "../../domain/offer-rules";
import type { OfferPage } from "../../offer.types";
import {
  copyDraft,
  draftExample,
  draftOf,
  draftTicket,
  fieldsOf,
  firstWrong,
  missingSteps,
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
const holiday = draft({ deal: "TEN", code: "holiday" });
const buttons = (d: OfferDraft) => missingSteps(d).map((step) => step.button);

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
  it("names the next thing, in the form's order", () => {
    expect(buttons(newDraft(TODAY))).toEqual(["Pick what they get", "Type a code"]);
    expect(buttons(draft({ deal: "PERCENT", openTo: "PICKED", limit: "" }))).toEqual([
      "Type the percent",
      "Type a code",
      "Pick a guest",
      "Type the limit",
    ]);
    expect(buttons(draft({ deal: "DOLLARS", code: "SAIL200" }))).toEqual([
      "Type how much off",
      "Type the smallest charter",
    ]);
  });

  it("asks for a deal and a code, and nothing else", () => {
    expect(buttons(holiday)).toEqual([]);
    expect(offerErrors(holiday)).toEqual({});
  });
});

describe("what's wrong", () => {
  it("takes 1 to 50 percent, and no more", () => {
    for (const percent of ["1", "7.5", "50", "12.25%"]) {
      expect(offerErrors({ ...holiday, deal: "PERCENT", percent })).toEqual({});
    }
    for (const percent of ["0", "0.5", "51", "ten", "7.123", "-5"]) {
      expect(offerErrors({ ...holiday, deal: "PERCENT", percent }).percentBps).toBeTruthy();
    }
  });

  it("needs a smallest charter for dollars off", () => {
    const d = { ...holiday, deal: "DOLLARS" as const, amount: "200" };
    expect(offerErrors(d)).toEqual({ minCharterCents: "Type the smallest charter it's for." });
    // Nothing typed yet: the amount is what's missing, never a percent.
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

  it("refuses a last day before the first, and half a use", () => {
    expect(offerErrors({ ...holiday, bookBy: "2026-12-21" }).bookBy).toBeTruthy();
    expect(offerErrors({ ...holiday, bookBy: TODAY })).toEqual({});
    expect(offerErrors({ ...holiday, limit: "2.5" }).maxUses).toBeTruthy();
    expect(offerErrors({ ...holiday, limit: "0" }).maxUses).toBeTruthy();
  });

  it("goes to the first wrong field in the form's order", () => {
    expect(firstWrong({})).toBeNull();
    expect(firstWrong({ name: "x", maxUses: "x", code: "x" })).toBe("code");
  });
});

describe("what the server refused", () => {
  it("says one sentence about several fields once, at the first of them", () => {
    const onATrip = ["HOLIDAY is on a trip, so what it gives can't change."];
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
    const d = { ...holiday, percent: "7", amount: "200", minimum: "900", picked: [ROBIN] };
    expect(fieldsOf(d)).toMatchObject({
      percentBps: 1000,
      amountCents: null,
      minCharterCents: null,
      pickedCustomerIds: [],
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

  it("copies the deal into a new one from today, without its code, name or a day that's gone", () => {
    const copy = copyDraft(saved, TODAY);
    expect(copy).toMatchObject({
      deal: "DOLLARS",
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
    expect(draftExample(holiday, FEE)?.sentence).toMatch(
      /^On a \$1,150 charter the guest saves \$115 and KOS keeps about \$\d+\.$/
    );
    expect(draftExample(newDraft(TODAY), FEE)).toBeNull();
    expect(draftExample(draft({ deal: "PERCENT", percent: "80" }), FEE)).toBeNull();
    expect(draftExample(draft({ deal: "DOLLARS", amount: "abc" }), FEE)).toBeNull();
  });

  it("says when KOS loses money", () => {
    expect(draftExample(holiday, FEE)?.losesMoney).toBe(false);
    expect(draftExample({ ...holiday, deal: "PERCENT", percent: "20" }, FEE)?.losesMoney).toBe(
      true
    );
  });
});

describe("the live ticket", () => {
  it("fills in as the form does, and never shows a deal the form refuses", () => {
    expect(draftTicket(newDraft(TODAY), NOW)).toMatchObject({
      code: "",
      percentBps: null,
      amountCents: null,
      status: "LIVE",
      used: 0,
    });
    expect(draftTicket(holiday, NOW)).toMatchObject({ code: "HOLIDAY", percentBps: 1000 });
    expect(
      draftTicket({ ...holiday, deal: "PERCENT", percent: "80", limit: "x" }, NOW)
    ).toMatchObject({ percentBps: null, maxUses: null });
  });

  it("says where the offer would stand", () => {
    expect(draftTicket({ ...holiday, startsOn: "2026-12-26" }, NOW).status).toBe("COMING_UP");
    const counts = { used: 5, booked: 4, turnedOff: false };
    expect(draftTicket({ ...holiday, limit: "5" }, NOW, counts).status).toBe("USED_UP");
    expect(draftTicket({ ...holiday, limit: "9" }, NOW, counts).status).toBe("LIVE");
    expect(draftTicket(holiday, NOW, { ...counts, turnedOff: true }).status).toBe("TURNED_OFF");
  });
});
