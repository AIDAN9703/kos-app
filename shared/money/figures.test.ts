import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { differingFigures, figuresFor, FIGURES_VERSION } from "./figures";
import { keptCents } from "./paid";
import { isFleetTrip, tripEconomics } from "./revenue";
import { moneyStanding } from "./trip-money";
import type { BoatMoneyFact, LineFact, PaymentFact, RefundFact, TripMoneyFacts } from "./types";

const MIAMI = "America/New_York";

const line = (
  kind: LineFact["kind"],
  amountCents: number,
  kosCostCents: number | null = null
): LineFact => ({
  kind,
  amountCents,
  tripBoatId: kind === "CHARTER" ? "tb1" : null,
  kosCostCents,
  refundId: null,
});
const payment = (id: string, amountCents: number, p: Partial<PaymentFact> = {}): PaymentFact => ({
  id,
  amountCents,
  state: "SUCCEEDED",
  method: "CARD",
  receivedAt: new Date("2026-06-01T12:00:00Z"),
  stripeFeeCents: null,
  ...p,
});
const refund = (amountCents: number, r: Partial<RefundFact> = {}): RefundFact => ({
  id: "r1",
  paymentId: "p1",
  kind: "REFUND",
  amountCents,
  status: "SUCCEEDED",
  refundedAt: new Date("2026-06-05T12:00:00Z"),
  createdAt: new Date("2026-06-05T12:00:00Z"),
  ...r,
});
const boat = (b: Partial<BoatMoneyFact> = {}): BoatMoneyFact => ({
  tripBoatId: "tb1",
  ownerAccountId: "owner-1",
  ownerIsHouse: false,
  ownerPayCents: 150_000,
  ownerPaySetAt: new Date("2026-06-01T12:00:00Z"),
  captainCostCents: 30_000,
  startsAt: new Date("2026-07-10T14:00:00Z"),
  endsAt: new Date("2026-07-10T22:00:00Z"),
  removedAt: null,
  ...b,
});

/** A $2,419.76 trip, paid in full: charter $2,000, an add-on $250 costing KOS $100, the fee, tax $80. */
const facts = (f: Partial<TripMoneyFacts> = {}): TripMoneyFacts => ({
  tripId: "t1",
  stage: "COMPLETED",
  serviceFeeBps: 399,
  closedAt: null,
  lines: [
    line("CHARTER", 200_000),
    line("ADD_ON", 25_000, 10_000),
    line("SERVICE_FEE", 8_976),
    line("TAX", 8_000),
  ],
  payments: [payment("p1", 120_488, { stripeFeeCents: 3_524 }), payment("p2", 121_488)],
  refunds: [],
  disputes: [],
  boats: [boat()],
  costs: [{ kind: "FUEL", amountCents: 12_000, tripBoatId: "tb1" }],
  commissions: [{ amountCents: 5_000, status: "OWED" }],
  schedule: {
    depositBps: 5000,
    balanceDueDays: 7,
    balanceDueOn: null,
    firstStartLocalDate: "2026-07-10",
    payLater: false,
  },
  ...f,
});

const dropped = { removedAt: new Date("2026-07-01T12:00:00Z") };

/** One trip per shape the stored row has to get right. */
const SHAPES: Record<string, TripMoneyFacts> = {
  sailed: facts(),
  cancelledWithKeptMoney: facts({
    stage: "CANCELLED",
    closedAt: new Date("2026-07-02T12:00:00Z"),
    payments: [payment("p1", 120_488, { stripeFeeCents: 3_524 })],
    refunds: [refund(60_000)],
    commissions: [],
  }),
  lostWithStripeFee: facts({
    stage: "LOST",
    closedAt: new Date("2026-06-20T12:00:00Z"),
    payments: [payment("p1", 120_488, { stripeFeeCents: 3_524 })],
    refunds: [refund(120_488)],
    commissions: [],
  }),
  houseBoatWithStoredOwnerPay: facts({ boats: [boat({ ownerIsHouse: true })] }),
  droppedBoat: facts({
    boats: [
      boat({
        ...dropped,
        startsAt: new Date("2026-07-09T14:00:00Z"),
        endsAt: new Date("2026-07-09T22:00:00Z"),
      }),
      boat({ tripBoatId: "tb2", ownerIsHouse: true, ownerPayCents: null }),
    ],
  }),
  allBoatsDropped: facts({
    boats: [boat(dropped)],
    schedule: { ...facts().schedule, firstStartLocalDate: null },
  }),
  refundPending: facts({ refunds: [refund(40_000, { status: "PENDING", refundedAt: null })] }),
  openDispute: facts({
    disputes: [{ id: "d1", paymentId: "p1", amountCents: 120_488, status: "OPEN", closedAt: null }],
  }),
  overpaid: facts({ payments: [...facts().payments, payment("p3", 5_000)] }),
};

describe("figuresFor", () => {
  it.each(Object.entries(SHAPES))("stores what the rules give: %s", (_shape, f) => {
    expect(figuresFor(f, MIAMI)).toMatchObject({
      ...moneyStanding(f),
      ...tripEconomics(f),
      keptCents: keptCents(f),
      isFleet: isFleetTrip(f),
      timezone: MIAMI,
    });
  });

  it("counts no commission with no commission row", () => {
    const none = figuresFor(facts({ stage: "CONFIRMED", commissions: [] }), MIAMI);
    expect(none).toMatchObject({ commissionCents: 0, commissionEstimated: false });
  });

  it("takes the trip's dates from the boats still on it", () => {
    expect(figuresFor(SHAPES.droppedBoat, MIAMI)).toMatchObject({
      firstStartAt: new Date("2026-07-10T14:00:00Z"),
      lastEndAt: new Date("2026-07-10T22:00:00Z"),
      sailsOn: "2026-07-10",
      isFleet: true,
    });
  });

  it("keeps a trip with every boat dropped on the dropped boat's day", () => {
    expect(figuresFor(SHAPES.allBoatsDropped, MIAMI)).toMatchObject({
      firstStartAt: null,
      lastEndAt: null,
      dueDate: null,
      sailsOn: "2026-07-10",
      isFleet: false,
    });
  });

  it("has no day for a trip with no boat row", () => {
    expect(figuresFor(facts({ boats: [] }), MIAMI).sailsOn).toBeNull();
  });

  it("cuts the day in the trip's zone: 23:30 on a month's last day stays in that month", () => {
    const late = facts({
      boats: [
        boat({
          startsAt: new Date("2026-08-01T03:30:00Z"),
          endsAt: new Date("2026-08-01T07:30:00Z"),
        }),
      ],
    });
    expect(figuresFor(late, MIAMI).sailsOn).toBe("2026-07-31");
    expect(figuresFor(late, "UTC").sailsOn).toBe("2026-08-01");
  });
});

describe("differingFigures", () => {
  const stored = figuresFor(facts(), MIAMI);

  it("names every field when nothing is stored", () => {
    expect(differingFigures(null, stored).sort()).toEqual(Object.keys(stored).sort());
  });

  it("finds nothing in a row worked out again, its dates new objects", () => {
    expect(differingFigures(stored, figuresFor(facts(), MIAMI))).toEqual([]);
  });

  it("names the fields that changed, a date and a date gone among them", () => {
    const later = figuresFor(SHAPES.droppedBoat, MIAMI);
    const moved = { ...later, firstStartAt: new Date("2026-07-10T15:00:00Z") };
    expect(differingFigures(later, moved)).toEqual(["firstStartAt"]);
    expect(differingFigures(later, { ...later, lastEndAt: null, balanceCents: 1 }).sort()).toEqual([
      "balanceCents",
      "lastEndAt",
    ]);
  });
});

/*
 * The guard on FIGURES_VERSION. When a rule changes what is stored, bump the version, then write
 * the file again: UPDATE_GOLDEN=1 npx vitest run --project unit shared/money/figures.test.ts
 * It is written only at a new version, so regenerating can't stand in for the bump.
 */
describe("the golden file", () => {
  const GOLDEN = fileURLToPath(new URL("./figures.golden.json", import.meta.url));

  it("still holds what these shapes give at this version", () => {
    const figures = Object.fromEntries(
      Object.entries(SHAPES).map(([shape, f]) => [shape, figuresFor(f, MIAMI)])
    );
    const made = JSON.parse(JSON.stringify({ version: FIGURES_VERSION, figures }));
    let golden = JSON.parse(readFileSync(GOLDEN, "utf8"));
    if (process.env.UPDATE_GOLDEN && golden.version !== FIGURES_VERSION) {
      writeFileSync(GOLDEN, `${JSON.stringify(made, null, 2)}\n`);
      golden = made;
    }
    expect(
      made,
      "the stored figures changed: bump FIGURES_VERSION and regenerate the golden file"
    ).toEqual(golden);
  });
});
