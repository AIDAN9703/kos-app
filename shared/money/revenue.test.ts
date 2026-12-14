import { describe, expect, it } from "vitest";
import { commissionAmountCents } from "./commission";
import { isFleetTrip, tripEconomics } from "./revenue";
import type { BoatMoneyFact, LineFact, PaymentFact, TripMoneyFacts } from "./types";

const line = (
  kind: LineFact["kind"],
  amountCents: number,
  kosCostCents: number | null = null
): LineFact => ({
  kind,
  amountCents,
  tripBoatId: kind === "CHARTER" || kind === "CLEANING" ? "tb1" : null,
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

/** A $2,575.76 trip: charter $2,000, cleaning $150, an add-on $250 costing KOS $100, the fee, tax $80. */
const facts = (f: Partial<TripMoneyFacts> = {}): TripMoneyFacts => ({
  tripId: "t1",
  stage: "COMPLETED",
  serviceFeeBps: 399,
  closedAt: null,
  lines: [
    line("CHARTER", 200_000),
    line("CLEANING", 15_000),
    line("ADD_ON", 25_000, 10_000),
    line("SERVICE_FEE", 9_576),
    line("TAX", 8_000),
  ],
  payments: [
    payment("p1", 128_788, { stripeFeeCents: 3_765 }),
    payment("p2", 128_788, { stripeFeeCents: 3_765 }),
    payment("p3", 5_000, { state: "FAILED", stripeFeeCents: 999 }),
  ],
  refunds: [],
  disputes: [],
  boats: [boat()],
  costs: [{ kind: "FUEL", amountCents: 12_000, tripBoatId: "tb1" }],
  commissions: [
    { amountCents: 5_000, status: "OWED" },
    { amountCents: 2_000, status: "PAID" },
    { amountCents: 9_999, status: "CANCELLED" },
  ],
  schedule: {
    depositBps: 5000,
    balanceDueDays: 7,
    balanceDueOn: null,
    firstStartLocalDate: "2026-07-10",
    payLater: false,
  },
  ...f,
});

describe("tripEconomics", () => {
  it("works out KOS keeps and KOS net on a sailed trip", () => {
    expect(tripEconomics(facts())).toEqual({
      grossCents: 257_576,
      taxCents: 8_000,
      ownerPayCents: 150_000,
      captainCostCents: 30_000,
      addOnCostCents: 10_000,
      tripCostCents: 12_000,
      kosKeepsCents: 47_576,
      commissionCents: 7_000,
      commissionEstimated: false,
      stripeFeesCents: 7_530,
      kosNetCents: 33_046,
    });
  });

  it("counts what KOS kept in KOS keeps on a cancelled trip (rule 15.3)", () => {
    const cancelled = facts({
      stage: "CANCELLED",
      closedAt: new Date("2026-07-01T00:00:00Z"),
      payments: [payment("p1", 128_788, { stripeFeeCents: 3_765 })],
      refunds: [
        {
          id: "r1",
          paymentId: "p1",
          kind: "REFUND",
          amountCents: 28_788,
          status: "SUCCEEDED",
          refundedAt: new Date("2026-07-01T00:00:00Z"),
          createdAt: new Date("2026-07-01T00:00:00Z"),
        },
      ],
      boats: [boat({ ownerPayCents: 58_000, captainCostCents: null })],
      costs: [],
      commissions: [{ amountCents: 5_000, status: "CANCELLED" }],
    });
    expect(tripEconomics(cancelled)).toEqual({
      grossCents: 100_000,
      taxCents: 8_000,
      ownerPayCents: 58_000,
      captainCostCents: 0,
      addOnCostCents: 10_000,
      tripCostCents: 0,
      kosKeepsCents: 24_000,
      commissionCents: 0,
      commissionEstimated: false,
      stripeFeesCents: 3_765,
      kosNetCents: 20_235,
    });
  });

  it("counts a lost trip as nothing: no gross and no costs", () => {
    expect(tripEconomics(facts({ stage: "LOST", payments: [], closedAt: new Date() }))).toEqual({
      grossCents: 0,
      taxCents: 0,
      ownerPayCents: 0,
      captainCostCents: 0,
      addOnCostCents: 0,
      tripCostCents: 0,
      kosKeepsCents: 0,
      commissionCents: 0,
      commissionEstimated: false,
      stripeFeesCents: 0,
      kosNetCents: 0,
    });
  });

  it("prices an open trip at its total, and counts a dropped boat's pay", () => {
    const open = facts({
      stage: "RESERVED",
      payments: [],
      boats: [
        boat(),
        boat({
          tripBoatId: "tb2",
          ownerPayCents: 20_000,
          captainCostCents: null,
          removedAt: new Date(),
        }),
      ],
    });
    expect(tripEconomics(open)).toMatchObject({
      grossCents: 257_576,
      ownerPayCents: 170_000,
      stripeFeesCents: 0,
    });
  });

  it("counts no Stripe fee on a manual payment", () => {
    const zelle = facts({
      payments: [payment("p1", 257_576, { method: "ZELLE", stripeFeeCents: null })],
    });
    expect(tripEconomics(zelle)).toMatchObject({ stripeFeesCents: 0, kosNetCents: 40_576 });
  });

  it("counts house boats and unset owner pay as 0", () => {
    const house = facts({ boats: [boat({ ownerIsHouse: true, ownerPayCents: null })] });
    expect(tripEconomics(house)).toMatchObject({ ownerPayCents: 0, kosKeepsCents: 197_576 });
  });

  it("ignores a legacy owner pay stored on a KOS fleet boat, as the money card does", () => {
    const legacy = facts({ boats: [boat({ ownerIsHouse: true, ownerPayCents: 450_000 })] });
    expect(tripEconomics(legacy)).toMatchObject({ ownerPayCents: 0, kosKeepsCents: 197_576 });
  });
});

describe("tripEconomics with the assigned broker's rate", () => {
  const noRows = (f: Partial<TripMoneyFacts> = {}) => facts({ commissions: [], ...f });

  it("estimates the commission as the rate of the trip price when none is recorded (PORTALS 8.2, B42)", () => {
    // The trip price is $2,575.76 − $80 tax = $2,495.76; × 20% = $499.152 → $499.15;
    // net = 47,576 − 49,915 − 7,530
    expect(tripEconomics(noRows(), { brokerRateBps: 2000 })).toMatchObject({
      kosKeepsCents: 47_576,
      commissionCents: 49_915,
      commissionEstimated: true,
      kosNetCents: -9_869,
    });
  });

  it("uses the recorded commissions over the rate", () => {
    expect(tripEconomics(facts(), { brokerRateBps: 2000 })).toMatchObject({
      commissionCents: 7_000,
      commissionEstimated: false,
      kosNetCents: 33_046,
    });
  });

  it("estimates nothing with no rate or on a lost trip, and still the trip price's share on a loss", () => {
    expect(tripEconomics(noRows(), { brokerRateBps: null })).toMatchObject({
      commissionCents: 0,
      commissionEstimated: false,
    });
    // What KOS keeps doesn't change a share of the price.
    const loss = noRows({ boats: [boat({ ownerPayCents: 250_000 })] });
    expect(tripEconomics(loss, { brokerRateBps: 2000 }).commissionCents).toBe(49_915);
    const lost = noRows({ stage: "LOST", payments: [], closedAt: new Date() });
    expect(tripEconomics(lost, { brokerRateBps: 2000 })).toMatchObject({
      commissionCents: 0,
      kosNetCents: 0,
    });
  });

  it("counts a cancelled commission as none recorded", () => {
    const cancelled = noRows({ commissions: [{ amountCents: 9_999, status: "CANCELLED" }] });
    expect(tripEconomics(cancelled, { brokerRateBps: 1000 })).toMatchObject({
      commissionCents: 24_958,
      commissionEstimated: true,
    });
  });
});

describe("isFleetTrip", () => {
  const house = boat({ tripBoatId: "tb2", ownerIsHouse: true });
  const dropped = { removedAt: new Date("2026-07-01T12:00:00Z") };

  it("is a KOS fleet trip only when every boat on it is KOS's", () => {
    expect(isFleetTrip(facts({ boats: [house] }))).toBe(true);
    expect(isFleetTrip(facts({ boats: [boat(), house] }))).toBe(false);
    expect(isFleetTrip(facts({ boats: [] }))).toBe(false);
  });

  it("counts dropped boats only when none is left", () => {
    expect(isFleetTrip(facts({ boats: [boat(dropped), house] }))).toBe(true);
    expect(isFleetTrip(facts({ boats: [boat(dropped)] }))).toBe(false);
    expect(isFleetTrip(facts({ boats: [{ ...house, ...dropped }] }))).toBe(true);
  });
});

describe("commissionAmountCents", () => {
  it("is a share of its basis", () => {
    expect(commissionAmountCents(47_576, 1000)).toBe(4_758); // 4757.6
    expect(commissionAmountCents(47_576, 0)).toBe(0);
  });

  it("is nothing on a loss", () => {
    expect(commissionAmountCents(-10_000, 1000)).toBe(0);
  });
});
