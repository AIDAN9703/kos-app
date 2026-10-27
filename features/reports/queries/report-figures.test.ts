import { describe, expect, it } from "vitest";
import type { BoardRow } from "@/features/trips/board.types";
import type { BoatMoneyFact, LineFact, PaymentFact, TripMoneyFacts } from "@/shared/money";
import {
  byUrgency,
  cancellationSuggestions,
  monthOf,
  monthsEndingWith,
  monthStart,
  nextMonth,
  outstanding,
  kosKeepsByBoat,
  boatFigures,
  sailFigures,
  suggestedPayWords,
  tripAttention,
} from "./report-figures";

const NY = "America/New_York";
const ATHENS = "Europe/Athens";

const line = (
  kind: LineFact["kind"],
  amountCents: number,
  tripBoatId: string | null = "tb1"
): LineFact => ({
  kind,
  amountCents,
  tripBoatId: kind === "SERVICE_FEE" || kind === "DISCOUNT" ? null : tripBoatId,
  kosCostCents: null,
  refundId: null,
});
const paid = (id: string, amountCents: number): PaymentFact => ({
  id,
  amountCents,
  state: "SUCCEEDED",
  method: "ZELLE",
  receivedAt: new Date("2026-06-01T12:00:00Z"),
  stripeFeeCents: null,
});
const boat = (b: Partial<BoatMoneyFact> = {}): BoatMoneyFact => ({
  tripBoatId: "tb1",
  ownerAccountId: "owner-1",
  ownerIsHouse: false,
  ownerPayCents: 60_000,
  ownerPaySetAt: new Date("2026-06-01T12:00:00Z"),
  captainCostCents: 10_000,
  startsAt: new Date("2026-07-10T14:00:00Z"),
  endsAt: new Date("2026-07-10T18:00:00Z"),
  removedAt: null,
  ...b,
});

/** A $1,039.90 trip: charter $1,000 and the 3.99% fee, due 7 days before 2026-07-10. */
const facts = (f: Partial<TripMoneyFacts> = {}): TripMoneyFacts => ({
  tripId: "t1",
  stage: "RESERVED",
  serviceFeeBps: 399,
  closedAt: null,
  lines: [line("CHARTER", 100_000), line("SERVICE_FEE", 3_990)],
  payments: [paid("p1", 51_995)],
  refunds: [],
  disputes: [],
  boats: [boat()],
  costs: [],
  commissions: [],
  schedule: {
    depositBps: 5000,
    balanceDueDays: 7,
    balanceDueOn: null,
    firstStartLocalDate: "2026-07-10",
    payLater: false,
  },
  ...f,
});

describe("months", () => {
  it("reads the month in the trip's own zone", () => {
    const at = new Date("2026-10-31T23:30:00Z");
    expect(monthOf(at, NY)).toBe("2026-10");
    expect(monthOf(at, ATHENS)).toBe("2026-11");
  });

  it("steps over the year", () => {
    expect(nextMonth("2026-12")).toBe("2027-01");
    expect(nextMonth("2026-09")).toBe("2026-10");
    expect(monthsEndingWith("2026-02", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monthsEndingWith("2026-02", 1)).toEqual(["2026-02"]);
  });

  it("starts a month at local midnight", () => {
    expect(monthStart("2026-03", NY).toISOString()).toBe("2026-03-01T05:00:00.000Z");
    expect(monthStart("2026-07", NY).toISOString()).toBe("2026-07-01T04:00:00.000Z");
  });
});

describe("sailFigures", () => {
  it("counts a booked trip's total as booked, and its KOS keeps", () => {
    // KOS keeps = 103,990 − owner pay 60,000 − captain 10,000
    expect(sailFigures(facts())).toEqual({
      booked: true,
      bookedCents: 103_990,
      kosKeepsCents: 33_990,
    });
    expect(sailFigures(facts({ stage: "COMPLETED" })).booked).toBe(true);
  });

  it("counts what KOS kept from a cancelled trip in KOS keeps, never as booked (15.3)", () => {
    const cancelled = facts({
      stage: "CANCELLED",
      boats: [boat({ ownerPayCents: 20_000, captainCostCents: null })],
    });
    // gross = paid 51,995; KOS keeps = 51,995 − 20,000
    expect(sailFigures(cancelled)).toEqual({
      booked: false,
      bookedCents: 0,
      kosKeepsCents: 31_995,
    });
  });

  it("adds nothing for open or lost trips", () => {
    for (const stage of ["REQUESTED", "QUOTED", "LOST"] as const) {
      expect(sailFigures(facts({ stage }))).toEqual({
        booked: false,
        bookedCents: 0,
        kosKeepsCents: 0,
      });
    }
  });
});

describe("outstanding", () => {
  it("is the booked trip's balance, with its due date", () => {
    expect(outstanding(facts(), "2026-06-20")).toEqual({
      balanceCents: 51_995,
      dueDate: "2026-07-03",
      overdue: false,
    });
    expect(outstanding(facts(), "2026-07-04")?.overdue).toBe(true);
  });

  it("is nothing when paid in full or not booked; pay later is owed but never overdue", () => {
    expect(outstanding(facts({ payments: [paid("p1", 103_990)] }), "2026-06-20")).toBeNull();
    expect(outstanding(facts({ stage: "QUOTED" }), "2026-06-20")).toBeNull();
    expect(outstanding(facts({ stage: "CANCELLED" }), "2026-06-20")).toBeNull();
    const payLater = facts({ payments: [], schedule: { ...facts().schedule, payLater: true } });
    expect(outstanding(payLater, "2026-07-20")).toEqual({
      balanceCents: 103_990,
      dueDate: "2026-07-03",
      overdue: false,
    });
  });

  it("puts overdue first, then the earliest due date, then the biggest balance", () => {
    const rows = [
      { id: "later", overdue: false, dueDate: "2026-08-01", balanceCents: 10 },
      { id: "none", overdue: false, dueDate: null, balanceCents: 999 },
      { id: "big", overdue: false, dueDate: "2026-07-01", balanceCents: 500 },
      { id: "small", overdue: false, dueDate: "2026-07-01", balanceCents: 50 },
      { id: "late", overdue: true, dueDate: "2026-06-01", balanceCents: 1 },
    ];
    expect(rows.sort(byUrgency).map((r) => r.id)).toEqual([
      "late",
      "big",
      "small",
      "later",
      "none",
    ]);
  });
});

describe("kosKeepsByBoat", () => {
  const house = (tripBoatId: string, b: Partial<BoatMoneyFact> = {}) =>
    boat({
      tripBoatId,
      ownerAccountId: "house",
      ownerIsHouse: true,
      ownerPayCents: null,
      ownerPaySetAt: null,
      captainCostCents: null,
      ...b,
    });
  const total = (shares: { cents: number }[]) => shares.reduce((sum, s) => sum + s.cents, 0);

  it("gives a one-boat trip all of it", () => {
    expect(kosKeepsByBoat(facts())).toEqual([{ tripBoatId: "tb1", cents: 33_990 }]);
  });

  it("keeps each boat's owner pay on that boat: an owner's boat and a house boat", () => {
    // $1,000 + $1,000 + 3.99% fee = $2,079.80; owner pay $900 on tb1: KOS keeps $1,179.80
    const two = facts({
      lines: [
        line("CHARTER", 100_000, "tb1"),
        line("CHARTER", 100_000, "tb2"),
        line("SERVICE_FEE", 7_980),
      ],
      boats: [boat({ ownerPayCents: 90_000, captainCostCents: null }), house("tb2")],
    });
    expect(sailFigures(two).kosKeepsCents).toBe(117_980);
    // Each keeps its own charter less its own costs, and half the fee
    expect(kosKeepsByBoat(two)).toEqual([
      { tripBoatId: "tb1", cents: 13_990 },
      { tripBoatId: "tb2", cents: 103_990 },
    ]);
  });

  it("keeps captain, add-on and linked costs on their boat; shares the rest by line weight", () => {
    // Fee base 100,000 + 50,000 + 10,000 − 15,000 = 145,000; fee 5,785.5 → 5,786
    const trip = facts({
      lines: [
        line("CHARTER", 100_000, "tb1"),
        line("CHARTER", 50_000, "tb2"),
        { ...line("ADD_ON", 10_000, "tb2"), kosCostCents: 6_000 },
        line("DISCOUNT", -15_000),
        line("SERVICE_FEE", 5_786),
      ],
      boats: [boat(), house("tb2", { captainCostCents: 5_000 })],
      costs: [
        { kind: "FUEL", amountCents: 3_000, tripBoatId: "tb2" },
        { kind: "DOCKAGE", amountCents: 1_500, tripBoatId: null },
      ],
    });
    // 150,786 − owner pay 60,000 − captains 15,000 − add-on cost 6,000 − costs 4,500
    expect(sailFigures(trip).kosKeepsCents).toBe(65_286);
    // Own parts 30,000 and 46,000; the rest (−10,714) split 100:60
    expect(kosKeepsByBoat(trip)).toEqual([
      { tripBoatId: "tb1", cents: 23_304 },
      { tripBoatId: "tb2", cents: 41_982 },
    ]);
  });

  it("shares a cancelled trip's kept money by line weight, less each boat's own costs", () => {
    const cancelled = facts({
      stage: "CANCELLED",
      lines: [
        line("CHARTER", 100_000, "tb1"),
        line("CHARTER", 100_000, "tb2"),
        line("SERVICE_FEE", 7_980),
      ],
      payments: [paid("p1", 103_990)],
      boats: [boat({ ownerPayCents: 20_000, captainCostCents: null }), house("tb2")],
    });
    // Kept 103,990 − owner pay 20,000
    expect(sailFigures(cancelled).kosKeepsCents).toBe(83_990);
    expect(kosKeepsByBoat(cancelled)).toEqual([
      { tripBoatId: "tb1", cents: 31_995 },
      { tripBoatId: "tb2", cents: 51_995 },
    ]);
  });

  it("charges a dropped boat's owner pay to the boats that stay", () => {
    const dropped = new Date("2026-06-15T12:00:00Z");
    const one = facts({
      boats: [boat(), boat({ tripBoatId: "tb2", ownerPayCents: 20_000, removedAt: dropped })],
    });
    // 103,990 − owner pay 80,000 − captains 20,000
    expect(kosKeepsByBoat(one)).toEqual([{ tripBoatId: "tb1", cents: 3_990 }]);
  });

  it("shares between every boat when all were dropped, adding up exactly", () => {
    const dropped = new Date("2026-06-15T12:00:00Z");
    const none = facts({
      lines: [line("SERVICE_FEE", 1)],
      boats: [
        boat({ removedAt: dropped }),
        boat({ tripBoatId: "tb2", ownerPayCents: 0, captainCostCents: null, removedAt: dropped }),
      ],
    });
    const shares = kosKeepsByBoat(none);
    expect(shares).toEqual([
      { tripBoatId: "tb1", cents: -69_999 },
      { tripBoatId: "tb2", cents: 0 },
    ]);
    expect(total(shares)).toBe(sailFigures(none).kosKeepsCents);
  });

  it("gives nothing for a trip that adds nothing, and no shares with no boats", () => {
    expect(kosKeepsByBoat(facts({ stage: "QUOTED" }))).toEqual([{ tripBoatId: "tb1", cents: 0 }]);
    expect(kosKeepsByBoat(facts({ stage: "LOST" }))).toEqual([{ tripBoatId: "tb1", cents: 0 }]);
    expect(kosKeepsByBoat(facts({ boats: [] }))).toEqual([]);
  });
});

describe("owner pay suggestions", () => {
  const cancelled = facts({
    stage: "CANCELLED",
    lines: [
      line("CHARTER", 100_000, "tb1"),
      line("CHARTER", 100_000, "tb2"),
      line("CHARTER", 50_000, "tb3"),
      line("SERVICE_FEE", 7_980),
    ],
    // Kept half of the 257,980 total
    payments: [paid("p1", 128_990)],
    boats: [
      boat({ ownerPayCents: 90_000 }),
      boat({ tripBoatId: "tb2", ownerIsHouse: true, ownerPayCents: null }),
      boat({ tripBoatId: "tb3", ownerPayCents: null }),
    ],
  });

  it("suggests each waiting owner's share of what was kept (9.3)", () => {
    expect(cancellationSuggestions(cancelled, new Set(["tb1", "tb2", "tb3"]))).toEqual([
      { tripBoatId: "tb1", cents: 45_000 },
    ]);
    // Not waiting on the cancellation: nothing to suggest
    expect(cancellationSuggestions(cancelled, new Set())).toEqual([]);
    // Nothing kept: the suggestion is 0
    expect(cancellationSuggestions({ ...cancelled, payments: [] }, new Set(["tb1"]))).toEqual([
      { tripBoatId: "tb1", cents: 0 },
    ]);
  });

  it("words the suggestion", () => {
    expect(suggestedPayWords([])).toBeNull();
    expect(suggestedPayWords([{ boatName: "Azimut 55", cents: 45_000 }])).toBe("suggested $450.00");
    expect(
      suggestedPayWords([
        { boatName: "Azimut 55", cents: 45_000 },
        { boatName: "Sea Ray", cents: 0 },
      ])
    ).toBe("suggested $450.00 for Azimut 55, $0.00 for Sea Ray");
  });
});

describe("tripAttention", () => {
  const row: BoardRow = {
    tripId: "t1",
    tripRef: "KOS-1042",
    stage: "QUOTED",
    customerName: "Maria Lopez",
    boats: [
      {
        name: "Azimut 55",
        startsAt: new Date("2026-07-11T14:00:00Z"),
        endsAt: new Date("2026-07-11T18:00:00Z"),
      },
      {
        name: "Sea Ray",
        startsAt: new Date("2026-07-10T14:00:00Z"),
        endsAt: new Date("2026-07-10T18:00:00Z"),
      },
    ],
    regionId: "miami",
    timezone: NY,
    staffUserId: null,
    staffName: null,
    totalCents: 103_990,
    paidCents: 0,
    balanceCents: 103_990,
    paymentStatus: "UNPAID",
    holdExpiresAt: new Date("2026-06-21T12:00:00Z"),
    dueDate: "2026-07-03",
    attention: ["HOLD_EXPIRING", "BALANCE_OVERDUE", "IMPORT_CLASH"],
    updatedAt: new Date("2026-06-01T12:00:00Z"),
  };

  it("makes a line per flag, timed by what it's about", () => {
    expect(tripAttention(row, "/brokers")).toEqual([
      {
        flag: "HOLD_EXPIRING",
        label: "Hold expiring: Maria Lopez, KOS-1042",
        href: "/brokers/trips/t1",
        at: new Date("2026-06-21T12:00:00Z"),
        tripId: "t1",
      },
      {
        flag: "BALANCE_OVERDUE",
        label: "Balance overdue: Maria Lopez, KOS-1042",
        href: "/brokers/trips/t1",
        at: new Date("2026-07-03T04:00:00Z"),
        tripId: "t1",
      },
      {
        flag: "IMPORT_CLASH",
        label: "Calendar clash: Maria Lopez, KOS-1042",
        href: "/brokers/trips/t1",
        at: new Date("2026-07-10T14:00:00Z"),
        tripId: "t1",
      },
    ]);
  });

  it("falls back to the last change for a trip with no boat", () => {
    const [item] = tripAttention({ ...row, boats: [], attention: ["REFUND_DUE"] }, "/admin");
    expect(item.at).toEqual(row.updatedAt);
    expect(item.href).toBe("/admin/trips/t1");
  });
});

describe("boatFigures (the boat page's year)", () => {
  const mine = new Set(["tb1"]);

  it("counts a booked trip's own lines as booked, and its KOS keeps", () => {
    expect(boatFigures([facts()], mine)).toEqual({ trips: 1, bookedCents: 100_000, kosKeepsCents: 33_990 });
  });

  it("takes only this boat's lines and share on a two-boat trip", () => {
    const two = facts({
      lines: [line("CHARTER", 100_000, "tb1"), line("CLEANING", 15_000, "tb1"), line("CHARTER", 100_000, "tb2"), line("SERVICE_FEE", 8_579)],
      boats: [boat({ ownerPayCents: 90_000, captainCostCents: null }), boat({ tripBoatId: "tb2", ownerPayCents: 80_000, captainCostCents: null })],
    });
    const shares = kosKeepsByBoat(two);
    const result = boatFigures([two], mine);
    expect(result.bookedCents).toBe(115_000);
    expect(result.kosKeepsCents).toBe(shares.find((s) => s.tripBoatId === "tb1")?.cents);
  });

  it("keeps what a cancelled trip kept, without booking it", () => {
    const cancelled = facts({ stage: "CANCELLED", boats: [boat({ ownerPayCents: 0, captainCostCents: null })] });
    expect(boatFigures([cancelled], mine)).toEqual({ trips: 0, bookedCents: 0, kosKeepsCents: 51_995 });
  });

  it("adds nothing for an open or lost trip, or another boat's", () => {
    expect(boatFigures([facts({ stage: "QUOTED" }), facts({ stage: "LOST" })], mine)).toEqual({
      trips: 0,
      bookedCents: 0,
      kosKeepsCents: 0,
    });
    expect(boatFigures([facts()], new Set(["other"]))).toEqual({ trips: 0, bookedCents: 0, kosKeepsCents: 0 });
  });
});
