import { describe, expect, it } from "vitest";
import { InvalidFields, parseOrThrow } from "@/shared/lib/errors";
import { offerFieldsSchema, type OfferFormInput } from "./offers.validation";

const ROBIN = "00000000-0000-4000-8000-000000000001";
const FORM: OfferFormInput = {
  name: " Holiday week ",
  code: " holi day ",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsOn: "2026-12-20",
  bookBy: "2027-01-04",
  maxUses: null,
  showOnSite: true,
  pickedCustomerIds: [],
};
const parse = (over: Partial<Record<keyof OfferFormInput, unknown>> = {}) =>
  parseOrThrow(offerFieldsSchema, { ...FORM, ...over });

/** The fields it was refused for. */
function wrong(over: Partial<Record<keyof OfferFormInput, unknown>>): Record<string, string[]> {
  try {
    parse(over);
  } catch (error) {
    if (error instanceof InvalidFields) return error.fieldErrors;
    throw error;
  }
  return {};
}

describe("offerFieldsSchema", () => {
  it("cleans the code and the name", () => {
    expect(parse()).toEqual({ ...FORM, name: "Holiday week", code: "HOLIDAY" });
  });

  it("refuses a code that isn't 4 to 20 letters and numbers", () => {
    for (const code of ["ABC", "HOLI-DAY", "A".repeat(21), ""]) {
      expect(wrong({ code }), code).toEqual({ code: ["Use 4 to 20 letters and numbers."] });
    }
  });

  it("takes 1% to 50%", () => {
    expect(wrong({ percentBps: 100 })).toEqual({});
    expect(wrong({ percentBps: 5000 })).toEqual({});
    for (const percentBps of [0, 99, 5001, "10"]) {
      expect(wrong({ percentBps }), String(percentBps)).toEqual({
        percentBps: ["Enter a percentage from 1 to 50."],
      });
    }
  });

  it("takes a percent or an amount, never both or neither", () => {
    expect(Object.keys(wrong({ percentBps: null }))).toEqual(["percentBps"]);
    expect(Object.keys(wrong({ amountCents: 20_000, minCharterCents: 200_000 }))).toEqual([
      "amountCents",
    ]);
  });

  it("needs a minimum charter for an amount, more than the amount", () => {
    const amount = { percentBps: null, amountCents: 20_000 };
    expect(wrong(amount)).toEqual({ minCharterCents: ["Enter a minimum charter price."] });
    expect(Object.keys(wrong({ ...amount, minCharterCents: 20_000 }))).toEqual(["minCharterCents"]);
    expect(parse({ ...amount, minCharterCents: 200_000 })).toMatchObject({
      amountCents: 20_000,
      minCharterCents: 200_000,
    });
  });

  it("empties what doesn't go with the choices made", () => {
    expect(parse({ minCharterCents: 200_000, pickedCustomerIds: [ROBIN] })).toMatchObject({
      minCharterCents: null,
      pickedCustomerIds: [],
    });
  });

  it("needs a customer when it's for specific customers, and each once", () => {
    expect(wrong({ openTo: "PICKED" })).toEqual({
      pickedCustomerIds: ["Select at least one customer."],
    });
    expect(parse({ openTo: "PICKED", pickedCustomerIds: [ROBIN, ROBIN] })).toMatchObject({
      pickedCustomerIds: [ROBIN],
    });
  });

  it("needs real days, and an end date on or after the start", () => {
    expect(wrong({ startsOn: "2026-02-30" })).toEqual({ startsOn: ["Select a start date."] });
    expect(Object.keys(wrong({ bookBy: "2026-12-19" }))).toEqual(["bookBy"]);
    expect(wrong({ bookBy: "2026-12-20" })).toEqual({});
    expect(wrong({ bookBy: null })).toEqual({});
  });

  it("takes a whole limit of 1 or more, or none", () => {
    for (const maxUses of [0, 1.5, -2]) {
      expect(wrong({ maxUses })).toEqual({ maxUses: ["Enter a whole number of 1 or more."] });
    }
    expect(parse({ maxUses: 1 }).maxUses).toBe(1);
  });
});
