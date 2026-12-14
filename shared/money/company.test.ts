import { describe, expect, it } from "vitest";
import { companyFigures, monthsCounted } from "./company";

const NOVEMBER = { from: "2026-11-01", before: "2026-12-01" };
const YEAR = { from: "2026-01-01", before: "2027-01-01" };
const ALL = {};

describe("monthsCounted", () => {
  const fromMarch = { startsOn: "2026-03-01", endsOn: null };

  it("counts each month from its start up to this one", () => {
    expect(monthsCounted(fromMarch, YEAR, "2026-11")).toBe(9);
    expect(monthsCounted(fromMarch, ALL, "2026-11")).toBe(9);
    expect(monthsCounted(fromMarch, NOVEMBER, "2026-11")).toBe(1);
  });

  it("starts mid-period", () => {
    expect(monthsCounted({ startsOn: "2026-10-01", endsOn: null }, YEAR, "2027-02")).toBe(3);
  });

  it("stops at the month it ends, which doesn't count", () => {
    const ended = { startsOn: "2026-03-01", endsOn: "2026-06-01" };
    expect(monthsCounted(ended, YEAR, "2026-11")).toBe(3);
    expect(monthsCounted(ended, { from: "2026-06-01", before: "2026-07-01" }, "2026-11")).toBe(0);
    expect(monthsCounted({ startsOn: "2026-03-01", endsOn: "2026-03-01" }, ALL, "2026-11")).toBe(0);
  });

  it("never counts a month that hasn't begun", () => {
    expect(monthsCounted(fromMarch, { from: "2026-12-01", before: "2027-01-01" }, "2026-11")).toBe(
      0
    );
    expect(monthsCounted({ startsOn: "2027-01-01", endsOn: null }, ALL, "2026-11")).toBe(0);
  });

  it("counts a month whose 1st is in the period", () => {
    expect(monthsCounted(fromMarch, { from: "2026-04-15", before: "2026-06-15" }, "2026-11")).toBe(
      2
    );
  });

  it("spans years", () => {
    expect(monthsCounted({ startsOn: "2025-11-01", endsOn: null }, ALL, "2027-02")).toBe(16);
  });
});

describe("companyFigures", () => {
  it("adds entries and monthly amounts per category, then the take", () => {
    const f = companyFigures({
      kosNetCents: 1_000_000,
      entrySums: [
        { kind: "EXPENSE", category: "SOFTWARE", cents: 12_000 },
        { kind: "INCOME", category: "MERCHANDISE", cents: 30_000 },
        { kind: "EXPENSE", category: "RENT", cents: 5_000 },
      ],
      recurring: [
        { kind: "EXPENSE", category: "RENT", cents: 200_000, startsOn: "2026-09-01", endsOn: null },
        {
          kind: "INCOME",
          category: "YACHT_MANAGEMENT",
          cents: 50_000,
          startsOn: "2026-01-01",
          endsOn: "2026-11-01",
        },
        {
          kind: "EXPENSE",
          category: "PAYROLL",
          cents: 400_000,
          startsOn: "2026-12-01",
          endsOn: null,
        },
      ],
      period: YEAR,
      thisMonth: "2026-11",
    });
    expect(f).toEqual({
      income: [
        { kind: "INCOME", category: "YACHT_MANAGEMENT", cents: 500_000 },
        { kind: "INCOME", category: "MERCHANDISE", cents: 30_000 },
      ],
      incomeCents: 530_000,
      overhead: [
        { kind: "EXPENSE", category: "RENT", cents: 605_000 },
        { kind: "EXPENSE", category: "SOFTWARE", cents: 12_000 },
      ],
      overheadCents: 617_000,
      takeCents: 913_000,
    });
  });

  it("is the KOS net alone with nothing entered", () => {
    expect(
      companyFigures({
        kosNetCents: -2_500,
        entrySums: [],
        recurring: [],
        period: NOVEMBER,
        thisMonth: "2026-11",
      })
    ).toEqual({ income: [], incomeCents: 0, overhead: [], overheadCents: 0, takeCents: -2_500 });
  });
});
