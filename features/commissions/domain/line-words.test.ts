import { describe, expect, it } from "vitest";
import { COMMISSION_STATE_WORDS, commissionTone, commissionWhen } from "./line-words";

describe("commissionTone", () => {
  it("reads paid green, an estimate neutral, owed amber once payable and blue before", () => {
    expect(commissionTone({ state: "PAID", payable: false })).toBe("ok");
    expect(commissionTone({ state: "ESTIMATE", payable: false })).toBe("neutral");
    expect(commissionTone({ state: "OWED", payable: true })).toBe("warn");
    expect(commissionTone({ state: "OWED", payable: false })).toBe("info");
  });
});

describe("commissionWhen", () => {
  it("says the payable day before it's paid, for an estimate and for owed", () => {
    expect(commissionWhen({ state: "ESTIMATE", payableOn: "2026-11-08", paidOn: null, paidVia: null })).toBe(
      "Payable Sun Nov 8"
    );
    expect(commissionWhen({ state: "OWED", payableOn: "2026-11-08", paidOn: null, paidVia: null })).toBe(
      "Payable Sun Nov 8"
    );
  });

  it("says when and how it was paid", () => {
    expect(commissionWhen({ state: "PAID", payableOn: "2026-11-08", paidOn: "2026-11-09", paidVia: "ZELLE" })).toBe(
      "Nov 9 · Zelle"
    );
    expect(commissionWhen({ state: "PAID", payableOn: null, paidOn: "2026-11-30", paidVia: "PAYROLL" })).toBe(
      "Nov 30 · payroll"
    );
  });

  it("says nothing without a day", () => {
    expect(commissionWhen({ state: "OWED", payableOn: null, paidOn: null, paidVia: null })).toBeNull();
    expect(commissionWhen({ state: "PAID", payableOn: null, paidOn: null, paidVia: null })).toBeNull();
  });

  it("has a word for every state", () => {
    expect(Object.values(COMMISSION_STATE_WORDS)).toEqual(["Estimate", "Owed", "Paid"]);
  });
});
