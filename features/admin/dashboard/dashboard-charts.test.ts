import { describe, expect, it } from "vitest";
import type { SourceCounts, SourceShares } from "@/features/reports/dashboard.types";
import { slotPeriod } from "@/shared/domain/period";
import {
  METRICS,
  REST,
  TRIPS_METRIC,
  axisTick,
  metricWords,
  paymentParts,
  rankedSources,
  shareWords,
  sliceOf,
  slotTick,
  sourceSlices,
} from "./dashboard-charts";

const money = { money: true };
const count = { money: false };

describe("metricWords", () => {
  it("shows money as whole dollars, compact only past a million", () => {
    expect(metricWords(money, 41_230_050)).toBe("$412,301");
    expect(metricWords(money, 99_999_900)).toBe("$999,999");
    expect(metricWords(money, 165_000_000)).toBe("$1.65M");
    expect(metricWords(money, 0)).toBe("$0");
  });

  it("shows trips as a plain count", () => {
    expect(metricWords(count, 1284)).toBe("1,284");
  });
});

describe("axisTick", () => {
  it("keeps money in full on an axis under $10,000", () => {
    const tick = axisTick(money, 800_000);
    expect(tick(250_000)).toBe("$2,500");
  });

  it("goes compact for every tick once the axis reaches $10,000", () => {
    const tick = axisTick(money, 1_200_000);
    expect(tick(0)).toBe("$0");
    expect(tick(500_000)).toBe("$5K");
    expect(tick(1_250_000)).toBe("$12.5K");
  });

  it("counts trips", () => {
    expect(axisTick(count, 40)(20)).toBe("20");
  });
});

describe("slotTick", () => {
  it("marks the year on the first bar and on January", () => {
    expect(slotTick({ key: "2026-02", shortLabel: "Feb" }, 0)).toBe("Feb '26");
    expect(slotTick({ key: "2026-03", shortLabel: "Mar" }, 1)).toBe("Mar");
    expect(slotTick({ key: "2027-01", shortLabel: "Jan" }, 11)).toBe("Jan '27");
  });

  it("leaves a year as it is", () => {
    expect(slotTick({ key: "2025", shortLabel: "2025" }, 0)).toBe("2025");
  });
});

describe("slotPeriod", () => {
  it("opens a month or a year", () => {
    expect(slotPeriod("2026-11")).toEqual({ kind: "month", month: "2026-11" });
    expect(slotPeriod("2026")).toEqual({ kind: "year", year: 2026 });
  });
});

describe("METRICS", () => {
  it("lists GMV, Expenses, Revenue and Trips, in that order", () => {
    expect(METRICS.map((m) => m.label)).toEqual(["GMV", "Expenses", "Revenue", "Trips"]);
  });
});

describe("paymentParts", () => {
  it("splits the bar into paid, ahead and sailed", () => {
    const parts = paymentParts({
      totalCents: 1000,
      paidCents: 600,
      balanceCents: 400,
      aheadBalanceCents: 300,
      sailedBalanceCents: 100,
    });
    expect(parts.map((p) => [p.key, p.share])).toEqual([
      ["paid", 0.6],
      ["ahead", 0.3],
      ["sailed", 0.1],
    ]);
  });

  it("draws nothing for an empty period, and no negative part", () => {
    const empty = paymentParts({
      totalCents: 0,
      paidCents: 0,
      balanceCents: 0,
      aheadBalanceCents: 0,
      sailedBalanceCents: 0,
    });
    expect(empty.every((p) => p.share === 0)).toBe(true);
    const refunded = paymentParts({
      totalCents: 100,
      paidCents: 100,
      balanceCents: -20,
      aheadBalanceCents: 0,
      sailedBalanceCents: -20,
    });
    expect(refunded.find((p) => p.key === "sailed")).toMatchObject({ cents: 0, share: 0 });
  });
});

const shares: SourceShares = {
  total: 20,
  totalGrossCents: 100_000,
  rows: [
    { source: "DIRECT", count: 8, grossCents: 20_000, share: 0.4, grossShare: 0.2 },
    { source: "BOATSETTER", count: 5, grossCents: 50_000, share: 0.25, grossShare: 0.5 },
    { source: "GOOGLE", count: 4, grossCents: 10_000, share: 0.2, grossShare: 0.1 },
    { source: "REFERRAL", count: 2, grossCents: 20_000, share: 0.1, grossShare: 0.2 },
    { source: "BACH", count: 1, grossCents: 0, share: 0.05, grossShare: 0 },
  ],
};

describe("rankedSources", () => {
  it("ranks by bookings, every source keeping its row", () => {
    expect(rankedSources(shares, "count").map((r) => [r.label, r.value])).toEqual([
      ["Direct", 8],
      ["Boatsetter", 5],
      ["Google", 4],
      ["Referral", 2],
      ["Bach", 1],
    ]);
  });

  it("ranks by GMV, ties in the list's order, leaving out sources with none", () => {
    expect(rankedSources(shares, "gross").map((r) => r.source)).toEqual([
      "BOATSETTER",
      "DIRECT",
      "REFERRAL",
      "GOOGLE",
    ]);
  });

  it("gives the tail the shared gray", () => {
    const google = rankedSources(shares, "count").find((r) => r.source === "GOOGLE");
    expect(google?.hue).toBe("var(--chart-other)");
  });
});

describe("sourceSlices", () => {
  it("keeps the fixed order and merges the tail into Everything else", () => {
    const slices = sourceSlices(shares, "count");
    expect(slices.map((s) => [s.id, s.value])).toEqual([
      ["DIRECT", 8],
      ["REFERRAL", 2],
      ["BOATSETTER", 5],
      [REST, 5],
    ]);
    expect(slices.at(-1)?.share).toBeCloseTo(0.25);
    expect(slices.at(-1)?.label).toBe("Everything else");
  });

  it("has no Everything else when the tail is empty", () => {
    const slices = sourceSlices({ ...shares, rows: shares.rows.slice(0, 2) }, "count");
    expect(slices.map((s) => s.id)).toEqual(["DIRECT", "BOATSETTER"]);
  });

  it("is empty with no bookings", () => {
    expect(sourceSlices({ total: 0, totalGrossCents: 0, rows: [] }, "count")).toEqual([]);
  });
});

/** The same bookings as `shares`, counted only (sourceCounts' shape: no gross). */
const counts: SourceCounts = {
  total: shares.total,
  rows: shares.rows.map((r) => ({ source: r.source, count: r.count, share: r.share })),
};

describe("sources counted only", () => {
  it("rank and slice exactly as by bookings with money", () => {
    expect(rankedSources(counts, "count")).toEqual(rankedSources(shares, "count"));
    expect(sourceSlices(counts, "count")).toEqual(sourceSlices(shares, "count"));
  });

  it("carry no gross anywhere", () => {
    expect(JSON.stringify(rankedSources(counts, "count"))).not.toMatch(/gross/i);
    expect(sourceSlices({ total: 0, rows: [] }, "count")).toEqual([]);
  });
});

describe("TRIPS_METRIC", () => {
  it("is Performance's Trips tab, and reads a bar that carries only trips", () => {
    expect(METRICS.at(-1)).toBe(TRIPS_METRIC);
    expect(TRIPS_METRIC.money).toBe(false);
    expect(TRIPS_METRIC.of({ trips: 7 })).toBe(7);
  });
});

describe("sliceOf and shareWords", () => {
  it("puts a tail source in Everything else", () => {
    expect(sliceOf("DIRECT")).toBe("DIRECT");
    expect(sliceOf("INSTAGRAM")).toBe(REST);
  });

  it("shows a share to one place", () => {
    expect(shareWords(0.4249)).toBe("42.5%");
    expect(shareWords(1)).toBe("100%");
    expect(shareWords(0)).toBe("0%");
    expect(shareWords(0.5)).toBe("50%");
  });
});
