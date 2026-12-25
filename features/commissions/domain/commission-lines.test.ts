import { describe, expect, it } from "vitest";
import { teamToday } from "@/shared/domain/local-time";
import {
  brokerCommissions,
  commissionLines,
  earnedByBroker,
  earningsLines,
  owedCents,
  payrollMonth,
  type CommissionRowFacts,
} from "./commission-lines";
import { payProblems } from "./pay";

const NY = "America/New_York";
const now = new Date("2026-11-10T15:00:00Z"); // Tue Nov 10
const today = "2026-11-10";

const row = (r: Partial<CommissionRowFacts> = {}): CommissionRowFacts => ({
  id: "c1",
  tripId: "t1042",
  tripNumber: 1042,
  stage: "COMPLETED",
  timezone: NY,
  boatName: "Kismet",
  startsAt: new Date("2026-11-07T15:00:00Z"),
  brokerId: "coast",
  brokerName: "Coastline Concierge",
  isTeam: false,
  brokerRateBps: 2000,
  zelleContact: "3055550142",
  status: "OWED",
  rateBps: 2000,
  basis: "TRIP_PRICE",
  amountCents: 9_762,
  lockedAt: new Date("2026-11-07T19:30:00Z"),
  payableOn: "2026-11-08",
  paidAt: null,
  paidVia: null,
  reference: null,
  figures: null,
  ...r,
});

/** A trip's stored figures: its price (before tax) and its last boat's end; what KOS keeps never moves a new row. */
const figures = (priceCents: number, lastEndAt: Date | null = null): CommissionRowFacts["figures"] => ({
  grossCents: priceCents + 700,
  taxCents: 700,
  kosKeepsCents: 1,
  lastEndAt,
});

describe("commissionLines", () => {
  it("shows a locked commission as owed and payable, and an upcoming one as an estimate", () => {
    const lines = commissionLines(
      [
        row(),
        row({
          id: "c2",
          tripId: "t1050",
          tripNumber: 1050,
          stage: "CONFIRMED",
          startsAt: new Date("2026-11-21T15:00:00Z"),
          lockedAt: null,
          payableOn: null,
          amountCents: 0,
          figures: figures(50_000, new Date("2026-11-21T19:00:00Z")),
        }),
      ],
      now
    );
    expect(lines).toEqual([
      expect.objectContaining({ id: "c1", tripRef: "KOS-1042", state: "OWED", amountCents: 9_762, payableOn: "2026-11-08", payable: true, startsOn: "2026-11-07" }),
      expect.objectContaining({ id: "c2", tripRef: "KOS-1050", state: "ESTIMATE", amountCents: 10_000, payableOn: "2026-11-22", payable: false }),
    ]);
  });

  it("drops a Lost trip's commission and keeps what was paid", () => {
    const lines = commissionLines(
      [
        row({ stage: "LOST", lockedAt: null, payableOn: null }),
        row({ id: "c3", status: "PAID", paidAt: new Date("2026-11-09T12:00:00Z"), paidVia: "ZELLE" }),
      ],
      now
    );
    expect(lines).toEqual([expect.objectContaining({ id: "c3", state: "PAID", paidOn: "2026-11-09", paidVia: "ZELLE", payable: false })]);
  });

  it("is payable from the team's day, wherever the trip is, as Mark paid takes it", () => {
    // An Athens trip that ended on Saturday, payable Sunday: 6 PM Saturday in Miami is already Sunday there.
    const athens = row({ timezone: "Europe/Athens" });
    const chicago = row({ timezone: "America/Chicago" });
    const at = (r: CommissionRowFacts, iso: string) => {
      const when = new Date(iso);
      const [line] = commissionLines([r], when);
      const accepted =
        payProblems(
          [{ tripRef: line.tripRef, due: { state: "OWED", amountCents: 9_762 }, payableOn: line.payableOn }],
          teamToday(when)
        ).length === 0;
      expect(line.payable).toBe(accepted);
      return line.payable;
    };
    for (const r of [athens, chicago, row()]) {
      expect(at(r, "2026-11-07T23:00:00Z")).toBe(false); // 6:00 PM Saturday in Miami
      expect(at(r, "2026-11-08T04:59:59Z")).toBe(false); // 11:59 PM
      expect(at(r, "2026-11-08T05:00:00Z")).toBe(true); // midnight, Sunday
    }
  });

  it("dates a payment on the team's calendar", () => {
    // Recorded as midday UTC of the day staff picked: 1 AM the next day in Auckland.
    const [line] = commissionLines(
      [row({ timezone: "Pacific/Auckland", status: "PAID", paidAt: new Date("2026-11-09T12:00:00Z"), paidVia: "ZELLE" })],
      now
    );
    expect(line.paidOn).toBe("2026-11-09");
  });

  it("reads an estimate as stored until its trip's figures are worked out", () => {
    const lines = commissionLines(
      [row({ stage: "CONFIRMED", lockedAt: null, payableOn: null, amountCents: 4_200 })],
      now
    );
    expect(lines).toEqual([expect.objectContaining({ state: "ESTIMATE", amountCents: 4_200, payableOn: null })]);
  });
});

describe("earnedByBroker", () => {
  it("adds up each broker's lines, saying when some of it is an estimate", () => {
    const lines = commissionLines(
      [
        row(),
        row({ id: "c2", stage: "CONFIRMED", lockedAt: null, payableOn: null, figures: figures(50_000) }),
        row({ id: "z1", brokerId: "zed", status: "PAID", paidAt: new Date("2026-11-09T12:00:00Z"), paidVia: "ZELLE" }),
      ],
      now
    );
    expect(earnedByBroker(lines)).toEqual(
      new Map([
        ["coast", { earnedCents: 9_762 + 10_000, estimated: true }],
        ["zed", { earnedCents: 9_762, estimated: false }],
      ])
    );
  });
});

describe("brokerCommissions and payrollMonth", () => {
  const ana = (r: Partial<CommissionRowFacts>) =>
    row({ brokerId: "ana", brokerName: "Ana Ruiz", isTeam: true, brokerRateBps: 1000, rateBps: 1000, zelleContact: null, ...r });
  const rows = [
    row(),
    row({ id: "c9", tripId: "t1001", tripNumber: 1001, status: "PAID", paidAt: new Date("2025-12-20T12:00:00Z"), paidVia: "ZELLE" }),
    ana({ id: "a1", tripId: "t1040", tripNumber: 1040, amountCents: 21_430, payableOn: "2026-10-30" }),
    ana({ id: "a2", tripId: "t1044", tripNumber: 1044, amountCents: 5_000, payableOn: "2026-11-08" }),
    ana({ id: "a3", tripId: "t1047", tripNumber: 1047, amountCents: 6_000, payableOn: "2026-11-20", lockedAt: null, stage: "CONFIRMED", figures: figures(60_000, new Date("2026-11-19T19:00:00Z")) }),
    row({ id: "z1", brokerId: "zed", brokerName: "Zed", tripId: "t1003", tripNumber: 1003, status: "PAID", paidAt: new Date("2025-06-01T12:00:00Z"), paidVia: "ZELLE" }),
  ];
  const lines = commissionLines(rows, now);
  const brokers = brokerCommissions(rows, lines, today);

  it("groups by broker, payable first, with last year's paid lines and empty brokers left out", () => {
    expect(brokers.map((b) => b.name)).toEqual(["Ana Ruiz", "Coastline Concierge"]);
    const coast = brokers.find((b) => b.brokerId === "coast")!;
    expect(coast.lines.map((l) => l.id)).toEqual(["c1"]);
    expect(coast.payableIds).toEqual(["c1"]);
    expect(coast.totals).toEqual({ estimateCents: 0, owedCents: 9_762, payableCents: 9_762, paidThisYearCents: 0 });
    // A team broker is paid through payroll, not Mark paid.
    expect(brokers.find((b) => b.brokerId === "ana")!.payableIds).toEqual([]);
  });

  it("lists the oldest month with payroll to pay, by team broker", () => {
    const october = payrollMonth(rows, lines, today, null);
    expect(october).toMatchObject({ month: "2026-10", totalCents: 21_430 });
    expect(october.rows).toEqual([
      expect.objectContaining({ name: "Ana Ruiz", payableIds: ["a1"], payableCents: 21_430, laterCents: 0, paidOn: null }),
    ]);
  });

  it("splits a month into what's payable now and what isn't yet", () => {
    const november = payrollMonth(rows, lines, today, "2026-11");
    expect(november.rows[0]).toMatchObject({ payableIds: ["a2"], payableCents: 5_000, laterCents: 6_000, totalCents: 11_000 });
  });

  it("shows a paid month as paid", () => {
    const paidRows = [ana({ id: "a1", status: "PAID", payableOn: "2026-10-30", paidAt: new Date("2026-11-01T12:00:00Z"), paidVia: "PAYROLL" })];
    const paid = commissionLines(paidRows, now);
    expect(payrollMonth(paidRows, paid, today, null)).toMatchObject({ month: "2026-11", rows: [] });
    expect(payrollMonth(paidRows, paid, today, "2026-10").rows[0]).toMatchObject({ paidOn: "2026-11-01", payableIds: [] });
  });

  it("keeps last year's paid months once the year turns, and leaves paid this year alone", () => {
    const january = new Date("2027-01-02T15:00:00Z");
    const paidRows = [ana({ id: "a1", status: "PAID", amountCents: 21_430, payableOn: "2026-12-15", paidAt: new Date("2026-12-31T15:00:00Z"), paidVia: "PAYROLL" })];
    const paid = commissionLines(paidRows, january);
    expect(payrollMonth(paidRows, paid, "2027-01-02", "2026-12")).toMatchObject({
      totalCents: 21_430,
      rows: [{ name: "Ana Ruiz", paidOn: "2026-12-31", payableIds: [] }],
    });
    expect(brokerCommissions(paidRows, paid, "2027-01-02")).toEqual([]);
  });

  it("adds up what's still owed, estimates included", () => {
    expect(owedCents(lines)).toBe(9_762 + 21_430 + 5_000 + 6_000);
  });
});

describe("earningsLines", () => {
  it("puts unpaid first, soonest payable first, then this year's paid, newest first", () => {
    const lines = commissionLines(
      [
        row({ id: "p1", status: "PAID", paidAt: new Date("2026-03-01T12:00:00Z"), paidVia: "ZELLE" }),
        row({ id: "p2", status: "PAID", paidAt: new Date("2026-09-01T12:00:00Z"), paidVia: "ZELLE" }),
        row({ id: "o2", payableOn: "2026-11-20" }),
        row({ id: "o1", payableOn: "2026-11-08" }),
        row({ id: "old", status: "PAID", paidAt: new Date("2025-09-01T12:00:00Z"), paidVia: "ZELLE" }),
      ],
      now
    );
    expect(earningsLines(lines, today).map((l) => l.id)).toEqual(["o1", "o2", "p2", "p1"]);
  });
});
