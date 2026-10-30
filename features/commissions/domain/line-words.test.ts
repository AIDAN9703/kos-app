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
  const now = new Date(2026, 9, 30);

  it("says the payable day before it's paid, for an estimate and for owed", () => {
    expect(
      commissionWhen(
        { state: "ESTIMATE", payableOn: "2026-11-08", paidOn: null, paidVia: null },
        now
      )
    ).toBe("Payable Sun, Nov 8");
    expect(
      commissionWhen({ state: "OWED", payableOn: "2026-11-08", paidOn: null, paidVia: null }, now)
    ).toBe("Payable Sun, Nov 8");
  });

  it("adds the year to a day in another year", () => {
    expect(
      commissionWhen({ state: "OWED", payableOn: "2027-01-01", paidOn: null, paidVia: null }, now)
    ).toBe("Payable Fri, Jan 1, 2027");
  });

  it("takes this year from the team's calendar, not the server's UTC clock", () => {
    // 8 PM Eastern on Dec 31: already 2027 in UTC, still 2026 at the desk.
    const newYearsEve = new Date("2027-01-01T01:00:00Z");
    expect(
      commissionWhen(
        { state: "OWED", payableOn: "2027-01-01", paidOn: null, paidVia: null },
        newYearsEve
      )
    ).toBe("Payable Fri, Jan 1, 2027");
    expect(
      commissionWhen(
        { state: "PAID", payableOn: null, paidOn: "2026-12-31", paidVia: "ZELLE" },
        newYearsEve
      )
    ).toBe("Thu, Dec 31 · Zelle");
  });

  it("says when and how it was paid", () => {
    expect(
      commissionWhen(
        { state: "PAID", payableOn: "2026-11-08", paidOn: "2026-11-09", paidVia: "ZELLE" },
        now
      )
    ).toBe("Mon, Nov 9 · Zelle");
    expect(
      commissionWhen(
        { state: "PAID", payableOn: null, paidOn: "2026-11-30", paidVia: "PAYROLL" },
        now
      )
    ).toBe("Mon, Nov 30 · payroll");
  });

  it("says nothing without a day", () => {
    expect(
      commissionWhen({ state: "OWED", payableOn: null, paidOn: null, paidVia: null }, now)
    ).toBeNull();
    expect(
      commissionWhen({ state: "PAID", payableOn: null, paidOn: null, paidVia: null }, now)
    ).toBeNull();
  });

  it("has a word for every state", () => {
    expect(Object.values(COMMISSION_STATE_WORDS)).toEqual(["Estimate", "Owed", "Paid"]);
  });
});
