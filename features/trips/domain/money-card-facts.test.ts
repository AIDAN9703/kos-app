import { describe, expect, it } from "vitest";
import { moneyCard } from "@/shared/money/money-card";
import type { TripMoneyFacts } from "@/shared/money/types";
import {
  lengthWords,
  moneyCardFacts,
  netWords,
  ownerPayoutOn,
  ownerPayoutWords,
  paidOutOn,
  type MoneyCardSource,
} from "./money-card-facts";

const NY = "America/New_York";
// Thu Oct 29 2026, 10:00 AM EDT (9.3's mock day).
const NOW = new Date("2026-10-29T14:00:00Z");
// Kismet, Sat Nov 7 2026, 10:00 AM–2:00 PM EST.
const STARTS = new Date("2026-11-07T15:00:00Z");
const ENDS = new Date("2026-11-07T19:00:00Z");

/** KOS-1042 (PORTALS 8.1) as Oct 29 has it: the card deposit paid, the balance due Oct 31. */
function facts(o: Partial<TripMoneyFacts> = {}): TripMoneyFacts {
  return {
    tripId: "t1042",
    stage: "CONFIRMED",
    serviceFeeBps: 399,
    closedAt: null,
    lines: [],
    payments: [
      {
        id: "p1",
        amountCents: 166_904,
        state: "SUCCEEDED",
        method: "CARD",
        receivedAt: new Date("2026-10-19T18:00:00Z"),
        stripeFeeCents: 4_870,
      },
    ],
    refunds: [],
    disputes: [],
    boats: [
      {
        tripBoatId: "tb1",
        ownerAccountId: "bayview",
        ownerIsHouse: false,
        ownerPayCents: 240_000,
        ownerPaySetAt: new Date("2026-10-18T20:00:00Z"),
        captainCostCents: 25_000,
        startsAt: STARTS,
        endsAt: ENDS,
        removedAt: null,
      },
    ],
    costs: [],
    commissions: [],
    schedule: {
      depositBps: 5000,
      balanceDueDays: 7,
      balanceDueOn: null,
      firstStartLocalDate: "2026-11-07",
      payLater: false,
    },
    ...o,
  };
}

type Boat = MoneyCardSource["boats"][number];
const kismet = (b: Partial<Boat> = {}): Boat => ({
  tripBoatId: "tb1",
  boatName: "Kismet",
  ownerName: "Bayview Marine LLC",
  captainName: "Dan Ortiz",
  payoutMethod: "STRIPE",
  releasedAt: null,
  netRate: { unit: "HOUR", quantity: 4, times: 1 },
  payoutHold: null,
  payouts: [],
  ...b,
});

function source(o: Partial<MoneyCardSource> = {}): MoneyCardSource {
  return {
    facts: facts(),
    timezone: NY,
    now: NOW,
    lines: [
      { kind: "CHARTER", amountCents: 276_000, tripBoatId: "tb1", kosCostCents: null, refundId: null, label: "Charter · Kismet", vendor: null },
      { kind: "CLEANING", amountCents: 15_000, tripBoatId: "tb1", kosCostCents: null, refundId: null, label: "Cleaning · Kismet", vendor: null },
      { kind: "ADD_ON", amountCents: 30_000, tripBoatId: "tb1", kosCostCents: 20_000, refundId: null, label: "Seabob", vendor: " " },
      { kind: "SERVICE_FEE", amountCents: 12_808, tripBoatId: null, kosCostCents: null, refundId: null, label: "Service fee", vendor: null },
    ],
    costs: [],
    payments: [{ id: "p1", reference: null, checkoutOption: "DEPOSIT" }],
    boats: [kismet()],
    ...o,
  };
}

describe("netWords", () => {
  it("says what owner pay is when it's the rate's net", () => {
    expect(netWords({ unit: "HOUR", quantity: 4, times: 1 })).toBe("4-hour net");
    expect(netWords({ unit: "DAY", quantity: 1, times: 3 })).toBe("3-day net");
    expect(netWords({ unit: "HOUR", quantity: 4, times: 2 })).toBe("4-hour net × 2");
    expect(netWords({ unit: "WEEK", quantity: 1, times: 1 })).toBe("1-week net");
  });
});

describe("lengthWords", () => {
  it("says how long a boat is out", () => {
    expect(lengthWords(STARTS, ENDS)).toBe("4 hours");
    expect(lengthWords(STARTS, new Date(STARTS.getTime() + 3_600_000))).toBe("1 hour");
    expect(lengthWords(STARTS, new Date(STARTS.getTime() + 2.5 * 3_600_000))).toBe("2.5 hours");
    expect(lengthWords(STARTS, new Date(STARTS.getTime() + 24 * 3_600_000))).toBe("1 day");
    expect(lengthWords(STARTS, new Date(STARTS.getTime() + 72 * 3_600_000))).toBe("3 days");
    expect(lengthWords(STARTS, STARTS)).toBeNull();
  });
});

describe("paidOutOn", () => {
  const paid = (amountCents: number, at: string, reversedCents = 0) => ({
    amountCents,
    reversedCents,
    status: "PAID" as const,
    paidAt: new Date(at),
  });

  it("is the last payout's local day once the pay is covered", () => {
    expect(
      paidOutOn(240_000, [paid(120_000, "2026-11-08T16:00:00Z"), paid(120_000, "2026-11-09T16:00:00Z")], NY)
    ).toBe("2026-11-09");
  });

  it("is null while some is owed, a payout was reversed, or nothing is owed", () => {
    expect(paidOutOn(240_000, [paid(120_000, "2026-11-08T16:00:00Z")], NY)).toBeNull();
    expect(paidOutOn(240_000, [paid(240_000, "2026-11-08T16:00:00Z", 10_000)], NY)).toBeNull();
    expect(
      paidOutOn(240_000, [{ amountCents: 240_000, reversedCents: 0, status: "HELD", paidAt: null }], NY)
    ).toBeNull();
    expect(paidOutOn(null, [], NY)).toBeNull();
    expect(paidOutOn(0, [], NY)).toBeNull();
  });

  it("is null when the paid rows carry no date", () => {
    expect(
      paidOutOn(1_000, [{ amountCents: 1_000, reversedCents: 0, status: "PAID", paidAt: null }], NY)
    ).toBeNull();
  });
});

describe("ownerPayoutOn", () => {
  const base = { endsAt: ENDS, timezone: NY, now: NOW, hold: null, releasedAt: ENDS };

  it("has no day for direct deposit until a super admin releases it (B37)", () => {
    expect(ownerPayoutOn({ ...base, method: "STRIPE", releasedAt: null })).toBeNull();
    // A Zelle is due the day after, released or not: Mark sent releases it.
    expect(ownerPayoutOn({ ...base, method: "ZELLE", releasedAt: null })).toBe("2026-11-08");
  });

  it("prints the day the run pays a released direct deposit, never 'the day after' (8.6)", () => {
    expect(ownerPayoutOn({ ...base, method: "STRIPE" })).toBe("2026-11-08");
    // Once that run has passed, the next one.
    expect(ownerPayoutOn({ ...base, method: "STRIPE", now: new Date("2026-11-12T18:00:00Z") })).toBe(
      "2026-11-13"
    );
  });

  it("is the local day after the trip for Zelle", () => {
    expect(ownerPayoutOn({ ...base, method: "ZELLE", now: new Date("2026-11-12T18:00:00Z") })).toBe(
      "2026-11-08"
    );
  });

  it("is nothing while a hold stops it, with no method, or outside the app", () => {
    expect(ownerPayoutOn({ ...base, method: "STRIPE", hold: "CANCELLED_AWAITING_DECISION" })).toBeNull();
    expect(ownerPayoutOn({ ...base, method: "STRIPE", hold: "DISPUTE_OPEN" })).toBeNull();
    expect(ownerPayoutOn({ ...base, method: "STRIPE", hold: "NOT_BOOKED" })).toBe("2026-11-08");
    expect(ownerPayoutOn({ ...base, method: null })).toBeNull();
    expect(ownerPayoutOn({ ...base, method: "OUTSIDE_APP" })).toBeNull();
  });
});

describe("moneyCardFacts", () => {
  it("gives the card 8.1's words for KOS-1042", () => {
    const f = moneyCardFacts(source());
    const card = moneyCard({
      facts: f,
      today: "2026-10-29",
      timezone: NY,
      broker: { name: "Coastline Concierge", rateBps: 1000, basis: "TRIP_PRICE", payableOn: "2026-11-08" },
    });
    expect(card.guest.map((l) => l.label)).toEqual([
      "Charter · Kismet · 4 hours",
      "Cleaning",
      "Seabob",
      "Service fee 3.99%",
      "Total",
      "Deposit · card · Oct 19",
      "Balance due",
    ]);
    const owner = card.whereItGoes.find((l) => l.kind === "OWNER");
    expect(owner).toMatchObject({
      label: "Owner gets · Bayview Marine LLC",
      amountCents: -240_000,
      // No day until a super admin releases it (B37).
      detail: "4-hour net · direct deposit",
    });
    const released = moneyCardFacts(source({ boats: [kismet({ releasedAt: NOW })] }));
    expect(released.boats[0].payoutOn).toBe("2026-11-08");
    expect(card.whereItGoes.find((l) => l.kind === "COSTS")?.detail).toBe(
      "Captain Dan Ortiz $250 · Seabob vendor $200"
    );
    expect(card.whereItGoes.find((l) => l.kind === "KOS_KEEPS")?.amountCents).toBe(48_808);
  });

  it("keeps the payments' reference and checkout option", () => {
    const f = moneyCardFacts(
      source({ payments: [{ id: "p1", reference: "8841", checkoutOption: "DEPOSIT" }] })
    );
    expect(f.payments[0]).toMatchObject({ id: "p1", reference: "8841", option: "DEPOSIT", amountCents: 166_904 });
    const bare = moneyCardFacts(source({ payments: [] }));
    expect(bare.payments[0]).toMatchObject({ reference: null, option: null });
  });

  it("names costs by their label, else their kind", () => {
    const f = moneyCardFacts(
      source({
        costs: [
          { kind: "FUEL", amountCents: 12_000, tripBoatId: null, label: null },
          { kind: "OTHER", amountCents: 5_000, tripBoatId: null, label: "Ice" },
        ],
      })
    );
    expect(f.costs.map((c) => c.label)).toEqual(["Fuel", "Ice"]);
  });

  it("says when a paid owner was paid, and no release day", () => {
    const f = moneyCardFacts(
      source({
        boats: [
          kismet({
            payouts: [{ amountCents: 240_000, reversedCents: 0, status: "PAID", paidAt: new Date("2026-11-09T16:00:00Z") }],
          }),
        ],
      })
    );
    expect(f.boats[0]).toMatchObject({ paidOutOn: "2026-11-09", payoutOn: null, payNote: "4-hour net" });
  });

  it("has no release day for KOS fleet, owner pay not set, or a boat it can't name", () => {
    const fleet = moneyCardFacts(
      source({
        facts: facts({ boats: [{ ...facts().boats[0], ownerIsHouse: true, ownerPayCents: null }] }),
        boats: [kismet({ netRate: null })],
      })
    );
    expect(fleet.boats[0]).toMatchObject({ payoutOn: null, paidOutOn: null, payNote: null });
    const unnamed = moneyCardFacts(source({ boats: [] }));
    expect(unnamed.boats[0]).toMatchObject({ boatName: "", ownerName: "", payoutMethod: null, payoutOn: null });
  });

  it("keeps the boat name on cleaning with two boats, and doesn't repeat the length", () => {
    const two = facts({
      boats: [facts().boats[0], { ...facts().boats[0], tripBoatId: "tb2" }],
    });
    const f = moneyCardFacts(
      source({
        facts: two,
        lines: [
          { kind: "CHARTER", amountCents: 1, tripBoatId: "tb1", kosCostCents: null, refundId: null, label: "Charter · Kismet · 4 hours", vendor: null },
          { kind: "CLEANING", amountCents: 1, tripBoatId: "tb1", kosCostCents: null, refundId: null, label: "Cleaning · Kismet", vendor: null },
          { kind: "OTHER", amountCents: 1, tripBoatId: null, kosCostCents: null, refundId: null, label: " ", vendor: null },
        ],
      })
    );
    expect(f.lines.map((l) => l.label)).toEqual(["Charter · Kismet · 4 hours", "Cleaning · Kismet", null]);
  });
});

describe("ownerPayoutWords (admin's payout words on the card, PORTALS 8.7)", () => {
  const AFTER = new Date("2026-11-08T12:00:00Z");
  const base = {
    ownerPayCents: 240_000,
    isHouse: false,
    method: "STRIPE" as const,
    endsAt: ENDS,
    timezone: NY,
    now: AFTER,
    hold: null,
    releasedAt: ENDS,
    payouts: [],
    payoutOn: "2026-11-08",
    paidOutOn: null,
  };
  const payout = (status: "PAID" | "HELD" | "PENDING" | "FAILED", amountCents = 240_000) => ({
    amountCents,
    reversedCents: 0,
    status,
    paidAt: status === "PAID" ? new Date("2026-11-09T15:00:00Z") : null,
  });

  it("says nothing before the trip ends, for KOS fleet, or while a decision holds it", () => {
    expect(ownerPayoutWords({ ...base, now: NOW })).toBeNull();
    expect(ownerPayoutWords({ ...base, isHouse: true })).toBeNull();
    expect(ownerPayoutWords({ ...base, hold: "CANCELLED_AWAITING_DECISION" })).toBeNull();
  });

  it("says a dispute holds it at any time", () => {
    expect(ownerPayoutWords({ ...base, now: NOW, hold: "DISPUTE_OPEN" })).toBe("held: dispute");
  });

  it("says direct deposit waits for a super admin's Release once the trip is over (B37)", () => {
    expect(ownerPayoutWords({ ...base, releasedAt: null, payoutOn: null })).toBe("to release");
    expect(
      ownerPayoutWords({ ...base, releasedAt: null, payoutOn: null, payouts: [payout("HELD", 120_000)] })
    ).toBe("held in their Stripe · to release");
  });

  it("says where the pay is once the trip is over", () => {
    expect(ownerPayoutWords({ ...base, payouts: [payout("HELD", 120_000)] })).toBe(
      "held in their Stripe · releases Sun, Nov 8"
    );
    expect(ownerPayoutWords({ ...base, method: "ZELLE" })).toBe("Zelle due Sun, Nov 8");
    expect(ownerPayoutWords({ ...base, payouts: [payout("PENDING")] })).toBe("payout in flight");
    expect(ownerPayoutWords({ ...base, payouts: [payout("PAID")], paidOutOn: "2026-11-09" })).toBe("paid Nov 9");
    expect(ownerPayoutWords({ ...base, payouts: [payout("FAILED")] })).toBe("payout failed");
  });

  it("puts them on the Owner gets line without naming Zelle twice", () => {
    const card = moneyCardFacts(source({ now: AFTER, boats: [{ ...kismet(), payoutMethod: "ZELLE" }] }));
    expect(card.boats[0].payoutWords).toBe("Zelle due Sun, Nov 8");
    const owner = moneyCard({ facts: card, today: "2026-11-08", timezone: NY, broker: null }).whereItGoes.find(
      (l) => l.kind === "OWNER"
    );
    expect(owner?.detail).toBe("4-hour net · Zelle due Sun, Nov 8");
  });
});
