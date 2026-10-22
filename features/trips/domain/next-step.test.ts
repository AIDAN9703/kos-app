import { describe, expect, it } from "vitest";
import type { TripStage } from "@/shared/domain/values";
import type { PayoutHold } from "@/shared/money/owner";
import type { TripMoney } from "@/shared/money/trip-money";
import { nextStep } from "./next-step";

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

const NOW = new Date("2026-07-01T12:00:00Z");
const LATER = new Date("2026-07-02T12:00:00Z");

type Input = Parameters<typeof nextStep>[0];
const next = (i: Partial<Input> & { stage: TripStage }) =>
  nextStep({
    money: money(),
    gaps: [],
    holdExpiresAt: null,
    paidButNotReserved: false,
    payoutHold: null,
    ownerPayMissing: false,
    now: NOW,
    ...i,
  });

describe("nextStep", () => {
  it("puts a refund due first", () => {
    expect(
      next({
        stage: "CONFIRMED",
        money: money({ refundDueCents: 10_000 }),
        paidButNotReserved: true,
      })
    ).toEqual({
      code: "REFUND_DUE",
      label: "Refund $100.00: the guest paid more than the total",
      tone: "problem",
      dueAt: null,
    });
  });

  it("then a paid trip whose dates were taken", () => {
    expect(
      next({ stage: "QUOTED", paidButNotReserved: true, money: money({ overdue: true }) })
    ).toMatchObject({
      code: "RESOLVE_SLOT",
      tone: "problem",
    });
  });

  it("then an overdue balance", () => {
    expect(
      next({ stage: "RESERVED", money: money({ overdue: true, balanceCents: 100_000 }) })
    ).toEqual({
      code: "COLLECT_BALANCE",
      label: "Collect the overdue balance of $1,000.00",
      tone: "problem",
      dueAt: null,
    });
  });

  describe("a Requested trip", () => {
    it("needs a price, then owner pay, then the quote sent", () => {
      expect(next({ stage: "REQUESTED", money: money({ totalCents: 0 }) })).toMatchObject({
        code: "PRICE",
        label: "Price the trip",
        tone: "action",
      });
      expect(next({ stage: "REQUESTED", ownerPayMissing: true })).toMatchObject({
        code: "PRICE",
        label: "Set the owner pay",
      });
      expect(next({ stage: "REQUESTED" })).toMatchObject({
        code: "SEND_QUOTE",
        label: "Send the quote",
        tone: "action",
      });
    });
  });

  describe("a Quoted trip", () => {
    it("needs a price when it has none", () => {
      expect(
        next({ stage: "QUOTED", money: money({ totalCents: 0 }), holdExpiresAt: LATER })
      ).toMatchObject({ code: "PRICE" });
      expect(next({ stage: "QUOTED", ownerPayMissing: true, holdExpiresAt: LATER })).toMatchObject({
        code: "PRICE",
      });
    });

    it("waits for the guest while the hold lasts", () => {
      expect(next({ stage: "QUOTED", holdExpiresAt: LATER })).toEqual({
        code: "WAIT_FOR_PAYMENT",
        label: "Waiting for the guest to pay",
        tone: "waiting",
        dueAt: LATER,
      });
    });

    it("waits for a bank payment to clear", () => {
      expect(next({ stage: "QUOTED", money: money({ clearingCents: 100_000 }) })).toMatchObject({
        code: "WAIT_FOR_PAYMENT",
        label: "Waiting for a bank payment to clear",
        dueAt: null,
      });
    });

    it("asks to extend the hold once it's gone or run out", () => {
      expect(next({ stage: "QUOTED" })).toMatchObject({
        code: "EXTEND_HOLD",
        tone: "action",
        dueAt: null,
      });
      expect(next({ stage: "QUOTED", holdExpiresAt: NOW })).toMatchObject({
        code: "EXTEND_HOLD",
        dueAt: NOW,
      });
    });
  });

  describe("a Reserved trip", () => {
    it("needs its boats confirmed, saying what's missing", () => {
      const reserved = {
        stage: "RESERVED" as const,
        money: money({ paidCents: 100_000, balanceCents: 100_000 }),
      };
      expect(
        next({ ...reserved, gaps: [{ tripBoatId: "tb1", missing: ["OWNER_OK", "CAPTAIN"] }] })
      ).toEqual({
        code: "CONFIRM_BOATS",
        label: "Get the owner's OK and assign a captain",
        tone: "action",
        dueAt: null,
      });
      expect(
        next({
          ...reserved,
          gaps: [
            { tripBoatId: "tb1", missing: ["OWNER_OK"] },
            { tripBoatId: "tb2", missing: ["OWNER_OK"] },
          ],
        }).label
      ).toBe("Get the owner's OK");
      expect(next({ ...reserved, gaps: [{ tripBoatId: "tb1", missing: ["CAPTAIN"] }] }).label).toBe(
        "Assign a captain"
      );
      expect(next({ ...reserved }).label).toBe("Confirm the trip");
    });
  });

  describe("a Confirmed or Completed trip", () => {
    it("needs its boats confirmed again when a gap opened after confirming", () => {
      const gaps = [{ tripBoatId: "tb2", missing: ["CAPTAIN" as const] }];
      const paid = money({ paidCents: 200_000, balanceCents: 0, status: "PAID" });
      expect(next({ stage: "CONFIRMED", money: paid, gaps })).toEqual({
        code: "CONFIRM_BOATS",
        label: "Assign a captain",
        tone: "action",
        dueAt: null,
      });
      expect(
        next({ stage: "CONFIRMED", gaps, payoutHold: "DROPPED_AWAITING_DECISION" })
      ).toMatchObject({ code: "CONFIRM_BOATS" });
      expect(next({ stage: "COMPLETED", money: paid, gaps })).toMatchObject({ code: "NONE" });
    });

    it("needs an owner pay decision a hold waits on", () => {
      for (const hold of ["DROPPED_AWAITING_DECISION", "REFUNDED_BEFORE_TRIP"] as PayoutHold[]) {
        expect(next({ stage: "CONFIRMED", payoutHold: hold })).toMatchObject({
          code: "DECIDE_OWNER_PAY",
          label: "Decide the owner's pay",
        });
      }
    });

    it("needs owner pay set when it's missing", () => {
      expect(next({ stage: "COMPLETED", ownerPayMissing: true })).toMatchObject({
        code: "DECIDE_OWNER_PAY",
        label: "Set the owner pay",
      });
    });

    it("waits for the balance", () => {
      expect(next({ stage: "CONFIRMED", money: money({ balanceCents: 100_000 }) })).toEqual({
        code: "COLLECT_BALANCE",
        label: "Waiting for the balance of $1,000.00",
        tone: "waiting",
        dueAt: null,
      });
    });

    it("is done once paid", () => {
      const paid = money({ paidCents: 200_000, balanceCents: 0, status: "PAID" });
      expect(next({ stage: "CONFIRMED", money: paid })).toEqual({
        code: "NONE",
        label: "All set: confirmed and paid",
        tone: "done",
        dueAt: null,
      });
      expect(next({ stage: "COMPLETED", money: paid })).toMatchObject({
        code: "NONE",
        label: "Completed",
      });
    });

    it("ignores holds that aren't a decision", () => {
      const paid = money({ balanceCents: 0 });
      expect(next({ stage: "COMPLETED", money: paid, payoutHold: "DISPUTE_OPEN" })).toMatchObject({
        code: "NONE",
      });
    });
  });

  describe("a closed trip", () => {
    it("needs the owner pay decided after a cancellation", () => {
      expect(
        next({
          stage: "CANCELLED",
          money: money({ balanceCents: 0 }),
          payoutHold: "CANCELLED_AWAITING_DECISION",
        })
      ).toMatchObject({
        code: "DECIDE_OWNER_PAY",
      });
    });

    it("is otherwise done", () => {
      expect(next({ stage: "CANCELLED", money: money({ balanceCents: 0 }) })).toMatchObject({
        code: "NONE",
        label: "Cancelled",
        tone: "done",
      });
      expect(
        next({ stage: "LOST", money: money({ balanceCents: 0 }), ownerPayMissing: true })
      ).toMatchObject({ code: "NONE", label: "Lost" });
    });

    it("flags money that landed on a Lost trip until it has gone back", () => {
      const stray = money({ balanceCents: 0, receivedCents: 5_000, paidCents: 5_000 });
      expect(next({ stage: "LOST", money: stray, payoutHold: "NOT_BOOKED" })).toEqual({
        code: "REFUND_DUE",
        label: "$50.00 landed on a Lost trip: refund it or reopen the trip",
        tone: "problem",
        dueAt: null,
      });
      const refunded = money({ balanceCents: 0, receivedCents: 5_000, refundedCents: 5_000 });
      expect(next({ stage: "LOST", money: refunded })).toMatchObject({ code: "NONE" });
      expect(next({ stage: "CANCELLED", money: stray })).toMatchObject({
        code: "NONE",
        label: "Cancelled",
      });
    });
  });
});
