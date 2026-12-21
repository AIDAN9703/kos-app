import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "@/shared/domain/policy";
import type { TripStage } from "@/shared/domain/values";
import type { TripMoney } from "@/shared/money/trip-money";
import { ATTENTION_FLAGS, attentionFlags, attentionFlagsFor, flagsForViewer } from "./attention";

const money = (m: Partial<TripMoney> = {}): TripMoney => ({
  totalCents: 200_000,
  feeCents: 7_678,
  receivedCents: 0,
  refundedCents: 0,
  paidCents: 0,
  clearingCents: 0,
  balanceCents: 200_000,
  refundDueCents: 0,
  depositCents: 100_000,
  dueDate: "2026-07-13",
  requiredToReserveCents: 100_000,
  status: "UNPAID",
  overdue: false,
  disputed: false,
  options: [],
  ...m,
});

const HOUR = 3_600_000;
const NOW = new Date("2026-07-01T12:00:00Z");
const inHours = (h: number) => new Date(NOW.getTime() + h * HOUR);

type Input = Parameters<typeof attentionFlags>[0];
const flags = (i: Partial<Input> & { stage: TripStage }) =>
  attentionFlags({
    money: money(),
    gaps: [],
    firstStartAt: inHours(24 * 10),
    holdExpiresAt: null,
    ownerPayMissing: false,
    payoutHolds: [],
    refundsNeedingReview: 0,
    importClash: false,
    now: NOW,
    policy: DEFAULT_POLICY,
    ...i,
  });

describe("attentionFlags", () => {
  it("is empty for a trip going well", () => {
    expect(flags({ stage: "QUOTED", holdExpiresAt: inHours(30) })).toEqual([]);
    expect(
      flags({ stage: "CONFIRMED", money: money({ paidCents: 100_000, receivedCents: 100_000 }) })
    ).toEqual([]);
  });

  it("PAID_NOT_RESERVED: the deposit paid on a Requested or Quoted trip", () => {
    const paid = money({ paidCents: 100_000, receivedCents: 100_000 });
    expect(flags({ stage: "QUOTED", money: paid })).toEqual(["PAID_NOT_RESERVED"]);
    expect(flags({ stage: "REQUESTED", money: paid })).toEqual(["PAID_NOT_RESERVED"]);
    expect(flags({ stage: "QUOTED", money: money({ paidCents: 99_999 }) })).toEqual([]);
    expect(flags({ stage: "RESERVED", money: paid })).toEqual([]);
  });

  it("PAID_NOT_RESERVED stays on from the due date, when the whole total is needed", () => {
    const dueDay = money({
      paidCents: 100_000,
      receivedCents: 100_000,
      requiredToReserveCents: 200_000,
    });
    expect(flags({ stage: "QUOTED", money: dueDay })).toEqual(["PAID_NOT_RESERVED"]);
  });

  it("PAID_NOT_RESERVED needs a price and money paid", () => {
    const comped = { totalCents: 0, depositCents: 0, requiredToReserveCents: 0 };
    expect(flags({ stage: "QUOTED", money: money(comped) })).toEqual([]);
    expect(flags({ stage: "QUOTED", money: money({ ...comped, paidCents: 5_000 }) })).toEqual([]);
    expect(flags({ stage: "QUOTED", money: money({ depositCents: 0 }) })).toEqual([]);
    expect(
      flags({ stage: "QUOTED", money: money({ depositCents: 0, paidCents: 1, receivedCents: 1 }) })
    ).toEqual(["PAID_NOT_RESERVED"]);
  });

  it("REFUND_DUE and BALANCE_OVERDUE come from the money", () => {
    expect(flags({ stage: "CONFIRMED", money: money({ refundDueCents: 1 }) })).toEqual([
      "REFUND_DUE",
    ]);
    expect(flags({ stage: "CONFIRMED", money: money({ overdue: true }) })).toEqual([
      "BALANCE_OVERDUE",
    ]);
  });

  it("NOT_CONFIRMED_SOON: still Reserved within notConfirmedAlertHours of the start", () => {
    expect(flags({ stage: "RESERVED", firstStartAt: inHours(48) })).toEqual(["NOT_CONFIRMED_SOON"]);
    expect(flags({ stage: "RESERVED", firstStartAt: inHours(1) })).toEqual(["NOT_CONFIRMED_SOON"]);
    expect(flags({ stage: "RESERVED", firstStartAt: inHours(49) })).toEqual([]);
    expect(flags({ stage: "RESERVED", firstStartAt: null })).toEqual([]);
    expect(
      flags({
        stage: "RESERVED",
        firstStartAt: inHours(60),
        policy: { ...DEFAULT_POLICY, notConfirmedAlertHours: 72 },
      })
    ).toEqual(["NOT_CONFIRMED_SOON"]);
  });

  it("NOT_CONFIRMED_SOON: stops once the trip has started", () => {
    const gaps = [{ tripBoatId: "tb2", missing: ["CAPTAIN" as const] }];
    expect(flags({ stage: "RESERVED", firstStartAt: inHours(0) })).toEqual([]);
    expect(flags({ stage: "RESERVED", firstStartAt: inHours(-2) })).toEqual([]);
    // Two days after it sailed, still Reserved (the run that completes it hadn't run).
    expect(flags({ stage: "RESERVED", firstStartAt: inHours(-48) })).toEqual([]);
    expect(flags({ stage: "CONFIRMED", firstStartAt: inHours(-1), gaps })).toEqual([]);
  });

  it("NOT_CONFIRMED_SOON: a Confirmed trip with a gap, but not one without", () => {
    const gaps = [{ tripBoatId: "tb2", missing: ["CAPTAIN" as const] }];
    expect(flags({ stage: "CONFIRMED", firstStartAt: inHours(10), gaps })).toEqual([
      "NOT_CONFIRMED_SOON",
    ]);
    expect(flags({ stage: "CONFIRMED", firstStartAt: inHours(10) })).toEqual([]);
  });

  it("HOLD_EXPIRING: a quote's hold in its last 12 hours", () => {
    expect(flags({ stage: "QUOTED", holdExpiresAt: inHours(12) })).toEqual(["HOLD_EXPIRING"]);
    expect(flags({ stage: "QUOTED", holdExpiresAt: inHours(1) })).toEqual(["HOLD_EXPIRING"]);
    expect(flags({ stage: "QUOTED", holdExpiresAt: inHours(13) })).toEqual([]);
    expect(flags({ stage: "QUOTED", holdExpiresAt: NOW })).toEqual([]);
    expect(flags({ stage: "QUOTED", holdExpiresAt: null })).toEqual([]);
    expect(flags({ stage: "RESERVED", holdExpiresAt: inHours(1) })).toEqual([]);
  });

  it("OWNER_PAY_MISSING: on a quoted or booked trip", () => {
    for (const stage of ["QUOTED", "RESERVED", "CONFIRMED", "COMPLETED"] as const) {
      expect(flags({ stage, ownerPayMissing: true, holdExpiresAt: inHours(30) })).toContain(
        "OWNER_PAY_MISSING"
      );
    }
    for (const stage of ["REQUESTED", "LOST", "CANCELLED"] as const) {
      expect(flags({ stage, ownerPayMissing: true })).not.toContain("OWNER_PAY_MISSING");
    }
  });

  it("OWNER_PAY_DECISION: a boat's pay waits on a decision", () => {
    for (const hold of [
      "CANCELLED_AWAITING_DECISION",
      "DROPPED_AWAITING_DECISION",
      "REFUNDED_BEFORE_TRIP",
    ] as const) {
      expect(flags({ stage: "CANCELLED", payoutHolds: [null, hold] })).toEqual([
        "OWNER_PAY_DECISION",
      ]);
    }
    expect(
      flags({
        stage: "QUOTED",
        holdExpiresAt: inHours(30),
        payoutHolds: ["NOT_BOOKED", "DISPUTE_OPEN", null],
      })
    ).toEqual([]);
  });

  it("REFUND_NEEDS_REVIEW, DISPUTE_OPEN", () => {
    expect(flags({ stage: "COMPLETED", refundsNeedingReview: 2 })).toEqual(["REFUND_NEEDS_REVIEW"]);
    expect(flags({ stage: "COMPLETED", money: money({ disputed: true }) })).toEqual([
      "DISPUTE_OPEN",
    ]);
  });

  it("IMPORT_CLASH on an open trip only", () => {
    expect(flags({ stage: "CONFIRMED", importClash: true })).toEqual(["IMPORT_CLASH"]);
    expect(flags({ stage: "COMPLETED", importClash: true })).toEqual([]);
    expect(flags({ stage: "LOST", importClash: true })).toEqual([]);
  });

  it("PAYMENT_ON_CLOSED_TRIP: money landed on a Lost trip", () => {
    const stray = money({ receivedCents: 5_000, paidCents: 5_000 });
    expect(flags({ stage: "LOST", money: stray })).toEqual(["PAYMENT_ON_CLOSED_TRIP"]);
    expect(flags({ stage: "LOST" })).toEqual([]);
    expect(flags({ stage: "CANCELLED", money: stray })).toEqual([]);
  });

  it("PAYMENT_ON_CLOSED_TRIP clears once the stray money has gone back", () => {
    const refunded = money({ receivedCents: 5_000, refundedCents: 5_000, paidCents: 0 });
    expect(flags({ stage: "LOST", money: refunded })).toEqual([]);
    const partly = money({ receivedCents: 5_000, refundedCents: 3_000, paidCents: 2_000 });
    expect(flags({ stage: "LOST", money: partly })).toEqual(["PAYMENT_ON_CLOSED_TRIP"]);
  });

  it("PAYMENT_ON_CLOSED_TRIP: money received on a Cancelled trip after it closed", () => {
    const closedAt = inHours(-48);
    const kept = money({ receivedCents: 60_000, paidCents: 60_000 });
    // Paid before it closed: KOS may keep it (a cancellation), nothing to flag.
    expect(
      flags({
        stage: "CANCELLED",
        money: kept,
        closedAt,
        payments: [{ receivedAt: inHours(-72), refundableCents: 50_000 }],
      })
    ).toEqual([]);
    // A payment landed after closing and is still refundable.
    expect(
      flags({
        stage: "CANCELLED",
        money: kept,
        closedAt,
        payments: [
          { receivedAt: inHours(-72), refundableCents: 50_000 },
          { receivedAt: inHours(-1), refundableCents: 10_000 },
        ],
      })
    ).toEqual(["PAYMENT_ON_CLOSED_TRIP"]);
  });

  it("PAYMENT_ON_CLOSED_TRIP on a Cancelled trip clears once the late payment went back", () => {
    const closedAt = inHours(-48);
    const late = { receivedAt: inHours(-1), refundableCents: 0 };
    expect(flags({ stage: "CANCELLED", closedAt, payments: [late] })).toEqual([]);
    // Exactly at closing isn't after it; no receipt time can't be judged.
    expect(
      flags({
        stage: "CANCELLED",
        closedAt,
        payments: [
          { receivedAt: closedAt, refundableCents: 5_000 },
          { receivedAt: null, refundableCents: 5_000 },
        ],
      })
    ).toEqual([]);
  });

  it("PAYMENT_ON_CLOSED_TRIP needs closedAt and payments for a Cancelled trip", () => {
    const late = [{ receivedAt: inHours(-1), refundableCents: 5_000 }];
    expect(flags({ stage: "CANCELLED", payments: late })).toEqual([]);
    expect(flags({ stage: "CANCELLED", closedAt: null, payments: late })).toEqual([]);
    expect(flags({ stage: "CANCELLED", closedAt: inHours(-48) })).toEqual([]);
    // Other stages never read them.
    expect(flags({ stage: "COMPLETED", closedAt: inHours(-48), payments: late })).toEqual([]);
  });

  it("lists several flags in the declared order", () => {
    expect(
      flags({
        stage: "RESERVED",
        money: money({ refundDueCents: 100, overdue: true, disputed: true }),
        firstStartAt: inHours(5),
        ownerPayMissing: true,
        payoutHolds: ["DROPPED_AWAITING_DECISION"],
        refundsNeedingReview: 1,
        importClash: true,
      })
    ).toEqual([
      "REFUND_DUE",
      "BALANCE_OVERDUE",
      "NOT_CONFIRMED_SOON",
      "OWNER_PAY_MISSING",
      "OWNER_PAY_DECISION",
      "REFUND_NEEDS_REVIEW",
      "DISPUTE_OPEN",
      "IMPORT_CLASH",
    ]);
  });
});

describe("attentionFlagsFor", () => {
  it("gives admins every flag, and keeps the owner-pay flags from anyone who doesn't see economics", () => {
    expect(attentionFlagsFor(true)).toEqual([...ATTENTION_FLAGS]);
    const broker = attentionFlagsFor(false);
    expect(broker).not.toContain("OWNER_PAY_MISSING");
    expect(broker).not.toContain("OWNER_PAY_DECISION");
    expect(broker).toHaveLength(ATTENTION_FLAGS.length - 2);
  });
});

describe("flagsForViewer", () => {
  it("takes the owner-pay flags off a trip's for a viewer without the economics, in order", () => {
    const flags = [
      "BALANCE_OVERDUE",
      "OWNER_PAY_MISSING",
      "OWNER_PAY_DECISION",
      "DISPUTE_OPEN",
    ] as const;
    expect(flagsForViewer(flags, true)).toEqual([...flags]);
    expect(flagsForViewer(flags, false)).toEqual(["BALANCE_OVERDUE", "DISPUTE_OPEN"]);
    expect(flagsForViewer(["OWNER_PAY_MISSING"], false)).toEqual([]);
    expect(flagsForViewer([], false)).toEqual([]);
  });
});
