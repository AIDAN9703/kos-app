import { describe, expect, it } from "vitest";
import {
  commissionBases,
  commissionDue,
  commissionPayable,
  commissionTotals,
  payrollMonthOf,
  rateWords,
  tripCommissions,
} from "./commission";
import type { CommissionFact } from "./types";

/** A row from before 0099: a share of what KOS keeps, whatever the trip price. */
const owed = (c: Partial<CommissionFact> = {}): CommissionFact => ({
  amountCents: 5_000,
  status: "OWED",
  rateBps: 2000,
  basis: "KOS_KEEPS",
  lockedAt: null,
  payableOn: null,
  ...c,
});
const locked = new Date("2026-11-07T19:00:00Z");
/** The trip price the older rows never look at. */
const PRICE = 300_000;

describe("commissionDue", () => {
  it("is an estimate at the frozen rate of KOS keeps today while the trip is booked", () => {
    expect(commissionDue(owed(), { stage: "RESERVED", kosKeepsCents: 48_808, tripPriceCents: PRICE })).toEqual({
      amountCents: 9_762, // 20% of $488.08 = $97.616
      state: "ESTIMATE",
    });
    expect(commissionDue(owed(), { stage: "CONFIRMED", kosKeepsCents: 40_000, tripPriceCents: PRICE }).amountCents).toBe(8_000);
  });

  it("is the locked amount once a Completed trip locks it, whatever KOS keeps later", () => {
    const row = owed({ amountCents: 9_762, lockedAt: locked, payableOn: "2026-11-08" });
    expect(commissionDue(row, { stage: "COMPLETED", kosKeepsCents: 10, tripPriceCents: PRICE })).toEqual({ amountCents: 9_762, state: "OWED" });
  });

  it("is still an estimate on a Completed trip that hasn't been locked yet", () => {
    expect(commissionDue(owed(), { stage: "COMPLETED", kosKeepsCents: 48_808, tripPriceCents: PRICE }).state).toBe("ESTIMATE");
  });

  it("is the frozen rate of what KOS kept on a Cancelled trip, owed once locked", () => {
    const row = owed({ amountCents: 1, lockedAt: locked, payableOn: "2026-10-26" });
    expect(commissionDue(row, { stage: "CANCELLED", kosKeepsCents: 146_904, tripPriceCents: PRICE })).toEqual({
      amountCents: 29_381,
      state: "OWED",
    });
  });

  it("pays nothing on a Lost trip, a cancelled row, or a loss", () => {
    expect(commissionDue(owed(), { stage: "LOST", kosKeepsCents: 50_000, tripPriceCents: PRICE })).toEqual({ amountCents: 0, state: "CANCELLED" });
    expect(commissionDue(owed({ status: "CANCELLED" }), { stage: "RESERVED", kosKeepsCents: 50_000, tripPriceCents: PRICE }).state).toBe("CANCELLED");
    expect(commissionDue(owed(), { stage: "RESERVED", kosKeepsCents: -20_000, tripPriceCents: PRICE }).amountCents).toBe(0);
  });

  it("is what was paid once paid, and a fixed amount as it stands", () => {
    const paid = owed({ status: "PAID", amountCents: 9_000, lockedAt: locked });
    expect(commissionDue(paid, { stage: "COMPLETED", kosKeepsCents: 99_999, tripPriceCents: PRICE })).toEqual({ amountCents: 9_000, state: "PAID" });
    // The old spreadsheet's rows have no rate.
    expect(commissionDue({ amountCents: 4_200, status: "OWED" }, { stage: "RESERVED", kosKeepsCents: 99_999, tripPriceCents: PRICE })).toEqual({
      amountCents: 4_200,
      state: "OWED",
    });
  });
});

describe("a share of the trip price (B42)", () => {
  const priced = (c: Partial<CommissionFact> = {}) => owed({ rateBps: 1000, basis: "TRIP_PRICE", ...c });

  it("is the frozen rate of the trip price, whatever KOS keeps", () => {
    expect(commissionDue(priced(), { stage: "RESERVED", kosKeepsCents: 48_808, tripPriceCents: 300_000 })).toEqual({
      amountCents: 30_000,
      state: "ESTIMATE",
    });
    expect(commissionDue(priced(), { stage: "RESERVED", kosKeepsCents: -5_000, tripPriceCents: 300_000 }).amountCents).toBe(30_000);
  });

  it("reads a row with no basis as the trip price", () => {
    const row = priced({ basis: undefined });
    expect(commissionDue(row, { stage: "CONFIRMED", kosKeepsCents: 1, tripPriceCents: 250_000 }).amountCents).toBe(25_000);
  });

  it("is the frozen rate of what was kept, less tax, on a Cancelled trip", () => {
    const row = priced({ lockedAt: locked, payableOn: "2026-10-26" });
    expect(commissionDue(row, { stage: "CANCELLED", kosKeepsCents: 1, tripPriceCents: 90_000 })).toEqual({
      amountCents: 9_000,
      state: "OWED",
    });
  });

  it("takes the trip price as the guest's total less tax", () => {
    expect(commissionBases({ grossCents: 327_000, taxCents: 27_000, kosKeepsCents: 48_808 })).toEqual({
      kosKeepsCents: 48_808,
      tripPriceCents: 300_000,
    });
  });

  it("says the rate with what it's a share of", () => {
    expect(rateWords(1000)).toBe("10% of the trip price");
    expect(rateWords(1250, "KOS_KEEPS")).toBe("12.5% of what KOS keeps");
  });
});

describe("tripCommissions", () => {
  it("adds up the rows that count and says whether any is an estimate", () => {
    const rows = [owed(), owed({ status: "CANCELLED", amountCents: 7_000 })];
    expect(tripCommissions(rows, { stage: "RESERVED", kosKeepsCents: 48_808, tripPriceCents: PRICE })).toEqual({
      totalCents: 9_762,
      estimated: true,
    });
    const done = [owed({ amountCents: 9_762, lockedAt: locked })];
    expect(tripCommissions(done, { stage: "COMPLETED", kosKeepsCents: 0, tripPriceCents: PRICE })).toEqual({ totalCents: 9_762, estimated: false });
  });
});

describe("commissionPayable", () => {
  it("is owed, locked and due by the day", () => {
    expect(commissionPayable({ state: "OWED", payableOn: "2026-11-08" }, "2026-11-08")).toBe(true);
    expect(commissionPayable({ state: "OWED", payableOn: "2026-11-08" }, "2026-11-07")).toBe(false);
    expect(commissionPayable({ state: "ESTIMATE", payableOn: "2026-11-08" }, "2026-11-09")).toBe(false);
    expect(commissionPayable({ state: "PAID", payableOn: "2026-11-08" }, "2026-11-09")).toBe(false);
    expect(commissionPayable({ state: "OWED", payableOn: null }, "2026-11-09")).toBe(false);
  });
});

describe("payrollMonthOf and commissionTotals", () => {
  it("files a commission under the month it's payable", () => {
    expect(payrollMonthOf("2026-10-31")).toBe("2026-10");
    expect(payrollMonthOf("2026-11-01")).toBe("2026-11");
  });

  it("adds up estimates, owed, payable and this year's paid", () => {
    const totals = commissionTotals(
      [
        { state: "ESTIMATE", amountCents: 1_000, payableOn: "2026-11-20", paidOn: null },
        { state: "OWED", amountCents: 2_000, payableOn: "2026-11-08", paidOn: null },
        { state: "OWED", amountCents: 4_000, payableOn: "2026-11-30", paidOn: null },
        { state: "PAID", amountCents: 8_000, payableOn: "2026-03-02", paidOn: "2026-03-02" },
        { state: "PAID", amountCents: 16_000, payableOn: "2025-12-30", paidOn: "2025-12-31" },
      ],
      "2026-11-10"
    );
    expect(totals).toEqual({ estimateCents: 1_000, owedCents: 6_000, payableCents: 2_000, paidThisYearCents: 8_000 });
  });
});
