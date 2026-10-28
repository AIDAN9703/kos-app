import { describe, expect, it } from "vitest";
import { dayWords, monthName, monthWords, parseMonth, shiftMonth } from "./commission-words";
import { paidSummary, paidViaFor, payProblems, payrollReference } from "./pay";

describe("payProblems", () => {
  const owed = { tripRef: "KOS-1042", due: { amountCents: 9_762, state: "OWED" as const }, payableOn: "2026-11-08" };

  it("lets a locked commission be paid on or after its payable day", () => {
    expect(payProblems([owed], "2026-11-08")).toEqual([]);
    expect(payProblems([owed], "2026-11-30")).toEqual([]);
  });

  it("says why the others can't be", () => {
    expect(
      payProblems(
        [
          { ...owed, payableOn: "2026-11-20" },
          { ...owed, tripRef: "KOS-1050", due: { amountCents: 10_000, state: "ESTIMATE" }, payableOn: null },
          { ...owed, tripRef: "KOS-1001", due: { amountCents: 9_000, state: "PAID" } },
          { ...owed, tripRef: "KOS-1003", due: { amountCents: 0, state: "CANCELLED" } },
        ],
        "2026-11-10"
      )
    ).toEqual([
      "KOS-1042's commission isn't payable until Fri Nov 20.",
      "KOS-1050 isn't done yet.",
      "KOS-1001's commission is already paid.",
      "KOS-1003 pays no commission.",
    ]);
  });
});

describe("how commissions are paid", () => {
  it("pays team brokers through payroll and outside brokers by Zelle", () => {
    expect(paidViaFor(true)).toBe("PAYROLL");
    expect(paidViaFor(false)).toBe("ZELLE");
    expect(payrollReference("2026-10")).toBe("Payroll October 2026");
    expect(paidSummary("Coastline Concierge", 9_762, "ZELLE")).toBe("Commission paid to Coastline Concierge: $97.62 by Zelle");
    expect(paidSummary("Ana Ruiz", 21_430, "PAYROLL")).toBe("Commission paid to Ana Ruiz: $214.30 through payroll");
  });
});

describe("commission words", () => {
  it("says days and months", () => {
    expect(dayWords("2026-11-08")).toBe("Sun Nov 8");
    expect(monthName("2026-10")).toBe("October");
    expect(monthWords("2026-10")).toBe("October 2026");
  });

  it("steps months across a year", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-10", 0)).toBe("2026-10");
  });

  it("reads a month from a link, or nothing", () => {
    expect(parseMonth("2026-10")).toBe("2026-10");
    expect(parseMonth(["2026-09", "2026-10"])).toBe("2026-09");
    expect(parseMonth("2026-13")).toBeNull();
    expect(parseMonth("October")).toBeNull();
    expect(parseMonth(undefined)).toBeNull();
  });
});
