import { describe, expect, it } from "vitest";
import {
  parsePeriod,
  periodParam,
  periodPhrase,
  periodRange,
  periodWords,
  shiftPeriod,
  type PeriodPick,
} from "./period";

const month = (m: string): PeriodPick => ({ kind: "month", month: m });
const year = (y: number): PeriodPick => ({ kind: "year", year: y });
const all: PeriodPick = { kind: "all" };

describe("parsePeriod", () => {
  it("reads a month, a year and all time", () => {
    expect(parsePeriod("2026-03", "2026-11-18")).toEqual(month("2026-03"));
    expect(parsePeriod("2025", "2026-11-18")).toEqual(year(2025));
    expect(parsePeriod("all", "2026-11-18")).toEqual(all);
  });

  it("is this month for anything else", () => {
    for (const raw of [null, "", "2026-13", "0999", "26", "ALL", "2026-11-01"]) {
      expect(parsePeriod(raw, "2026-11-18")).toEqual(month("2026-11"));
    }
  });
});

describe("periodParam", () => {
  it("is what parsePeriod reads back", () => {
    for (const p of [month("2026-03"), year(2025), all]) {
      expect(parsePeriod(periodParam(p), "2026-11-18")).toEqual(p);
    }
  });
});

describe("periodRange", () => {
  it("is half-open on the first days", () => {
    expect(periodRange(month("2026-12"))).toEqual({ from: "2026-12-01", before: "2027-01-01" });
    expect(periodRange(year(2026))).toEqual({ from: "2026-01-01", before: "2027-01-01" });
  });

  it("is unbounded for all time", () => {
    expect(periodRange(all)).toEqual({});
  });
});

describe("periodWords", () => {
  it("says each period", () => {
    expect(periodWords(month("2026-11"))).toBe("November 2026");
    expect(periodWords(year(2026))).toBe("2026");
    expect(periodWords(all)).toBe("All time");
  });
});

describe("periodPhrase", () => {
  it("puts the period after the lead, all time after a comma", () => {
    expect(periodPhrase("Booked", month("2026-11"))).toBe("Booked in November 2026");
    expect(periodPhrase("Booked", year(2026))).toBe("Booked in 2026");
    expect(periodPhrase("Booked", all)).toBe("Booked, all time");
  });
});

describe("shiftPeriod", () => {
  it("steps a month across a year and a year by one", () => {
    expect(shiftPeriod(month("2026-12"), 1)).toEqual(month("2027-01"));
    expect(shiftPeriod(month("2026-01"), -1)).toEqual(month("2025-12"));
    expect(shiftPeriod(year(2026), -1)).toEqual(year(2025));
  });

  it("has nothing either side of all time", () => {
    expect(shiftPeriod(all, 1)).toBeNull();
  });
});
