import { describe, expect, it } from "vitest";
import type { TripStage } from "@/shared/domain/values";
import {
  ownerSharesForPayment,
  payoutHold,
  payoutPosition,
  payoutReleasable,
  sentToOwnersCents,
  type PayoutHoldFacts,
} from "./owner";
import type { PayoutFact } from "./types";

const row = (
  r: Partial<PayoutFact> & Pick<PayoutFact, "id" | "amountCents" | "status">
): PayoutFact => ({
  ownerAccountId: "owner-now",
  reversedCents: 0,
  method: "STRIPE",
  paymentId: null,
  ...r,
});

describe("payoutPosition", () => {
  it("adds up what's paid, held and pending", () => {
    const rows = [
      row({ id: "a", amountCents: 30_000, status: "PAID" }),
      row({ id: "b", amountCents: 20_000, status: "HELD" }),
      row({ id: "c", amountCents: 10_000, status: "PENDING" }),
      row({ id: "d", amountCents: 5_000, status: "FAILED" }),
      row({ id: "e", amountCents: 7_000, status: "REVERSED", reversedCents: 7_000 }),
    ];
    expect(
      payoutPosition({ ownerPayCents: 100_000, currentOwnerAccountId: "owner-now", rows })
    ).toEqual({
      owedCents: 100_000,
      paidCents: 30_000,
      heldCents: 20_000,
      pendingCents: 10_000,
      unpaidCents: 70_000,
      uncoveredCents: 40_000,
    });
  });

  it("nets out reversals and void rows", () => {
    const rows = [
      row({ id: "a", amountCents: 40_000, status: "HELD", reversedCents: 15_000 }),
      row({ id: "z", amountCents: 25_000, status: "PAID", method: "ZELLE" }),
      row({ id: "v", amountCents: -25_000, status: "PAID", method: "ZELLE" }),
    ];
    expect(
      payoutPosition({ ownerPayCents: 50_000, currentOwnerAccountId: "owner-now", rows })
    ).toMatchObject({
      paidCents: 0,
      heldCents: 25_000,
      unpaidCents: 50_000,
      uncoveredCents: 25_000,
    });
  });

  it("counts a previous owner's paid rows but not their held or pending ones", () => {
    const rows = [
      row({ id: "old-paid", amountCents: 10_000, status: "PAID", ownerAccountId: "owner-before" }),
      row({ id: "old-held", amountCents: 20_000, status: "HELD", ownerAccountId: "owner-before" }),
      row({
        id: "old-pending",
        amountCents: 5_000,
        status: "PENDING",
        ownerAccountId: "owner-before",
      }),
      row({ id: "new-held", amountCents: 30_000, status: "HELD" }),
    ];
    expect(
      payoutPosition({ ownerPayCents: 60_000, currentOwnerAccountId: "owner-now", rows })
    ).toEqual({
      owedCents: 60_000,
      paidCents: 10_000,
      heldCents: 30_000,
      pendingCents: 0,
      unpaidCents: 50_000,
      uncoveredCents: 20_000,
    });
  });

  it("goes below 0 when more went out than is now owed", () => {
    const rows = [row({ id: "a", amountCents: 80_000, status: "HELD" })];
    expect(
      payoutPosition({ ownerPayCents: 50_000, currentOwnerAccountId: "owner-now", rows })
    ).toMatchObject({
      unpaidCents: 50_000,
      uncoveredCents: -30_000,
    });
  });

  it("owes nothing when owner pay isn't set", () => {
    expect(
      payoutPosition({ ownerPayCents: null, currentOwnerAccountId: "owner-now", rows: [] })
    ).toEqual({
      owedCents: 0,
      paidCents: 0,
      heldCents: 0,
      pendingCents: 0,
      unpaidCents: 0,
      uncoveredCents: 0,
    });
  });
});

describe("sentToOwnersCents", () => {
  it("counts PAID and HELD rows of any owner, net of reversals", () => {
    const rows = [
      row({ id: "a", amountCents: 30_000, status: "PAID", ownerAccountId: "owner-before" }),
      row({ id: "b", amountCents: 20_000, status: "HELD", reversedCents: 5_000 }),
      row({ id: "c", amountCents: 10_000, status: "PENDING" }),
      row({ id: "d", amountCents: 5_000, status: "FAILED" }),
      row({ id: "e", amountCents: 7_000, status: "REVERSED", reversedCents: 7_000 }),
    ];
    expect(sentToOwnersCents(rows)).toBe(45_000);
  });

  it("nets a voided Zelle payout to 0", () => {
    const rows = [
      row({ id: "z", amountCents: 25_000, status: "PAID", method: "ZELLE" }),
      row({ id: "v", amountCents: -25_000, status: "PAID", method: "ZELLE" }),
    ];
    expect(sentToOwnersCents(rows)).toBe(0);
  });

  it("is 0 with nothing", () => {
    expect(sentToOwnersCents([])).toBe(0);
  });
});

describe("ownerSharesForPayment", () => {
  const boats = [
    { tripBoatId: "tb1", ownerPayCents: 120_000, coveredCents: 0 },
    { tripBoatId: "tb2", ownerPayCents: 80_000, coveredCents: 0 },
  ];

  it("sets aside each boat's share of what's paid so far, across 2 boats", () => {
    // $3,000 trip, $1,500 deposit: half of each owner pay.
    expect(
      ownerSharesForPayment({
        paymentCents: 150_000,
        tripTotalCents: 300_000,
        tripPaidCents: 150_000,
        boats,
      })
    ).toEqual([
      { tripBoatId: "tb1", cents: 60_000 },
      { tripBoatId: "tb2", cents: 40_000 },
    ]);
  });

  it("takes off what's already covered, so the balance payment tops each boat up", () => {
    const covered = [
      { tripBoatId: "tb1", ownerPayCents: 120_000, coveredCents: 60_000 },
      { tripBoatId: "tb2", ownerPayCents: 80_000, coveredCents: 40_000 },
    ];
    expect(
      ownerSharesForPayment({
        paymentCents: 150_000,
        tripTotalCents: 300_000,
        tripPaidCents: 300_000,
        boats: covered,
      })
    ).toEqual([
      { tripBoatId: "tb1", cents: 60_000 },
      { tripBoatId: "tb2", cents: 40_000 },
    ]);
  });

  it("caps the shares at the charge, split in proportion", () => {
    // The trip is paid in full, so both boats are due their whole pay ($2,000),
    // but this $300.01 charge can carry only $300.01 of it.
    const heavy = [
      { tripBoatId: "tb1", ownerPayCents: 150_000, coveredCents: 0 },
      { tripBoatId: "tb2", ownerPayCents: 50_000, coveredCents: 0 },
    ];
    const shares = ownerSharesForPayment({
      paymentCents: 30_001,
      tripTotalCents: 200_000,
      tripPaidCents: 200_000,
      boats: heavy,
    });
    expect(shares).toEqual([
      { tripBoatId: "tb1", cents: 22_501 },
      { tripBoatId: "tb2", cents: 7_500 },
    ]);
    expect(shares.reduce((a, s) => a + s.cents, 0)).toBe(30_001);
  });

  it("leaves out a boat whose capped share rounds to nothing", () => {
    const tiny = [
      { tripBoatId: "tb1", ownerPayCents: 100_000, coveredCents: 0 },
      { tripBoatId: "tb2", ownerPayCents: 1, coveredCents: 0 },
    ];
    expect(
      ownerSharesForPayment({
        paymentCents: 10,
        tripTotalCents: 100_001,
        tripPaidCents: 100_001,
        boats: tiny,
      })
    ).toEqual([{ tripBoatId: "tb1", cents: 10 }]);
  });

  it("pays a boat its whole owner pay once the trip is paid in full or more", () => {
    expect(
      ownerSharesForPayment({
        paymentCents: 500_000,
        tripTotalCents: 300_000,
        tripPaidCents: 350_000,
        boats: [{ tripBoatId: "tb1", ownerPayCents: 120_000, coveredCents: 20_000 }],
      })
    ).toEqual([{ tripBoatId: "tb1", cents: 100_000 }]);
  });

  it("rounds each share half up", () => {
    expect(
      ownerSharesForPayment({
        paymentCents: 100_000,
        tripTotalCents: 300_000,
        tripPaidCents: 100_000,
        boats: [{ tripBoatId: "tb1", ownerPayCents: 100_001, coveredCents: 0 }],
      })
    ).toEqual([{ tripBoatId: "tb1", cents: 33_334 }]); // 33_333.67
  });

  it("leaves out boats that are covered or over-covered", () => {
    const covered = [
      { tripBoatId: "tb1", ownerPayCents: 120_000, coveredCents: 60_000 },
      { tripBoatId: "tb2", ownerPayCents: 80_000, coveredCents: 90_000 },
    ];
    expect(
      ownerSharesForPayment({
        paymentCents: 10_000,
        tripTotalCents: 300_000,
        tripPaidCents: 150_000,
        boats: covered,
      })
    ).toEqual([]);
  });

  it("sets nothing aside for a payment of 0, or while nothing is paid", () => {
    expect(
      ownerSharesForPayment({
        paymentCents: 0,
        tripTotalCents: 300_000,
        tripPaidCents: 150_000,
        boats,
      })
    ).toEqual([]);
    expect(
      ownerSharesForPayment({
        paymentCents: 50_000,
        tripTotalCents: 300_000,
        tripPaidCents: 0,
        boats,
      })
    ).toEqual([]);
    expect(
      ownerSharesForPayment({
        paymentCents: 50_000,
        tripTotalCents: 300_000,
        tripPaidCents: -10_000,
        boats,
      })
    ).toEqual([]);
  });

  it("refuses fractions", () => {
    expect(() =>
      ownerSharesForPayment({ paymentCents: 1.5, tripTotalCents: 1, tripPaidCents: 1, boats })
    ).toThrow(RangeError);
  });
});

describe("payoutHold", () => {
  const t = (iso: string) => new Date(iso);
  const facts = (f: Partial<PayoutHoldFacts> = {}): PayoutHoldFacts => ({
    stage: "COMPLETED",
    tripClosedAt: null,
    boatRemovedAt: null,
    ownerPaySetAt: t("2026-06-01T12:00:00Z"),
    boatEndsAt: t("2026-07-10T22:00:00Z"),
    tripPaidCents: 300_000,
    lastRefundAt: null,
    hasOpenDispute: false,
    ...f,
  });

  it("is null for a booked trip with nothing waiting", () => {
    for (const stage of ["RESERVED", "CONFIRMED", "COMPLETED"] as TripStage[]) {
      expect(payoutHold(facts({ stage }))).toBeNull();
    }
  });

  it("holds during an open dispute, ahead of everything else", () => {
    expect(payoutHold(facts({ hasOpenDispute: true }))).toBe("DISPUTE_OPEN");
    expect(
      payoutHold(
        facts({ hasOpenDispute: true, stage: "CANCELLED", tripClosedAt: t("2026-06-05T00:00:00Z") })
      )
    ).toBe("DISPUTE_OPEN");
  });

  describe("a cancelled trip", () => {
    const closedAt = t("2026-06-05T00:00:00Z");

    it("waits when owner pay was set before it was cancelled", () => {
      expect(payoutHold(facts({ stage: "CANCELLED", tripClosedAt: closedAt }))).toBe(
        "CANCELLED_AWAITING_DECISION"
      );
    });

    it("waits when owner pay was never set", () => {
      expect(
        payoutHold(facts({ stage: "CANCELLED", tripClosedAt: closedAt, ownerPaySetAt: null }))
      ).toBe("CANCELLED_AWAITING_DECISION");
    });

    it("waits when it has no close time (it can't, but the hold is the safe side)", () => {
      expect(payoutHold(facts({ stage: "CANCELLED", tripClosedAt: null }))).toBe(
        "CANCELLED_AWAITING_DECISION"
      );
    });

    it("is released by a decision after the cancellation, even at the same amount", () => {
      expect(
        payoutHold(
          facts({
            stage: "CANCELLED",
            tripClosedAt: closedAt,
            ownerPaySetAt: t("2026-06-06T00:00:00Z"),
          })
        )
      ).toBeNull();
      expect(
        payoutHold(facts({ stage: "CANCELLED", tripClosedAt: closedAt, ownerPaySetAt: closedAt }))
      ).toBeNull();
    });
  });

  describe("a dropped boat", () => {
    const removedAt = t("2026-06-10T00:00:00Z");

    it("waits when owner pay was set before the boat was dropped", () => {
      expect(payoutHold(facts({ boatRemovedAt: removedAt }))).toBe("DROPPED_AWAITING_DECISION");
      expect(payoutHold(facts({ boatRemovedAt: removedAt, ownerPaySetAt: null }))).toBe(
        "DROPPED_AWAITING_DECISION"
      );
    });

    it("is released by a decision after the drop", () => {
      expect(
        payoutHold(facts({ boatRemovedAt: removedAt, ownerPaySetAt: t("2026-06-11T00:00:00Z") }))
      ).toBeNull();
    });

    it("comes after the cancellation hold", () => {
      expect(
        payoutHold(
          facts({
            stage: "CANCELLED",
            tripClosedAt: t("2026-06-12T00:00:00Z"),
            boatRemovedAt: removedAt,
          })
        )
      ).toBe("CANCELLED_AWAITING_DECISION");
    });

    it("is checked on a cancelled trip whose pay was decided", () => {
      expect(
        payoutHold(
          facts({
            stage: "CANCELLED",
            tripClosedAt: t("2026-06-08T00:00:00Z"),
            ownerPaySetAt: t("2026-06-09T00:00:00Z"),
            boatRemovedAt: removedAt,
          })
        )
      ).toBe("DROPPED_AWAITING_DECISION");
    });
  });

  describe("a trip refunded before it sailed", () => {
    const refundAt = t("2026-07-01T00:00:00Z");

    it("waits when everything went back before the boat's end and pay was set before the refund", () => {
      expect(payoutHold(facts({ tripPaidCents: 0, lastRefundAt: refundAt }))).toBe(
        "REFUNDED_BEFORE_TRIP"
      );
      expect(
        payoutHold(facts({ tripPaidCents: -100, lastRefundAt: refundAt, ownerPaySetAt: null }))
      ).toBe("REFUNDED_BEFORE_TRIP");
    });

    it("doesn't wait while money is still paid", () => {
      expect(payoutHold(facts({ tripPaidCents: 1, lastRefundAt: refundAt }))).toBeNull();
    });

    it("doesn't wait without a refund (nothing was ever paid)", () => {
      expect(payoutHold(facts({ tripPaidCents: 0, lastRefundAt: null }))).toBeNull();
    });

    it("doesn't wait for a goodwill refund after the trip (rule 9.7)", () => {
      expect(
        payoutHold(facts({ tripPaidCents: 0, lastRefundAt: t("2026-07-11T00:00:00Z") }))
      ).toBeNull();
      expect(
        payoutHold(facts({ tripPaidCents: 0, lastRefundAt: t("2026-07-10T22:00:00Z") }))
      ).toBeNull();
    });

    it("is released by a decision after the refund", () => {
      expect(
        payoutHold(
          facts({
            tripPaidCents: 0,
            lastRefundAt: refundAt,
            ownerPaySetAt: t("2026-07-02T00:00:00Z"),
          })
        )
      ).toBeNull();
    });
  });

  it.each(["REQUESTED", "QUOTED", "LOST"] as const)("holds a %s trip as not booked", (stage) => {
    expect(payoutHold(facts({ stage }))).toBe("NOT_BOOKED");
  });

  it("checks the refund before the stage", () => {
    expect(
      payoutHold(
        facts({ stage: "QUOTED", tripPaidCents: 0, lastRefundAt: t("2026-07-01T00:00:00Z") })
      )
    ).toBe("REFUNDED_BEFORE_TRIP");
  });
});

describe("payoutReleasable", () => {
  const ends = new Date("2026-07-10T22:00:00Z");

  it("is never before the trip ends, and from its end on", () => {
    expect(payoutReleasable({ boatEndsAt: ends, now: new Date("2026-07-10T12:00:00Z") })).toBe(
      false
    );
    expect(payoutReleasable({ boatEndsAt: ends, now: ends })).toBe(true);
    expect(payoutReleasable({ boatEndsAt: ends, now: new Date("2026-07-20T00:00:00Z") })).toBe(
      true
    );
  });
});
