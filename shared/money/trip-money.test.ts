import { describe, expect, it } from "vitest";
import { moneyStanding, payNowOf, tripMoney } from "./trip-money";
import type { DisputeFact, LineFact, PaymentFact, RefundFact, TripMoneyFacts } from "./types";

const line = (
  kind: LineFact["kind"],
  amountCents: number,
  refundId: string | null = null
): LineFact => ({
  kind,
  amountCents,
  tripBoatId: kind === "CHARTER" ? "tb1" : null,
  kosCostCents: null,
  refundId,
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
const refund = (
  r: Partial<RefundFact> & Pick<RefundFact, "id" | "paymentId" | "amountCents">
): RefundFact => ({
  kind: "REFUND",
  status: "SUCCEEDED",
  refundedAt: new Date("2026-06-05T12:00:00Z"),
  createdAt: new Date("2026-06-05T12:00:00Z"),
  ...r,
});
const dispute = (d: Partial<DisputeFact>): DisputeFact => ({
  id: "d1",
  paymentId: "p1",
  amountCents: 50_000,
  status: "OPEN",
  closedAt: null,
  ...d,
});

/** A $2,079.80 quote: charter $2,000, the fee. Due 7 days before 2026-07-20. */
const facts = (f: Partial<TripMoneyFacts> = {}): TripMoneyFacts => ({
  tripId: "t1",
  stage: "QUOTED",
  serviceFeeBps: 399,
  closedAt: null,
  lines: [line("CHARTER", 200_000), line("SERVICE_FEE", 7_980)],
  payments: [],
  refunds: [],
  disputes: [],
  boats: [],
  costs: [],
  commissions: [],
  schedule: {
    depositBps: 5000,
    balanceDueDays: 7,
    balanceDueOn: null,
    firstStartLocalDate: "2026-07-20",
    payLater: false,
  },
  ...f,
});

describe("tripMoney", () => {
  it("offers the deposit on a fresh quote outside the window", () => {
    expect(tripMoney(facts(), "2026-07-01")).toEqual({
      totalCents: 207_980,
      feeCents: 7_980,
      receivedCents: 0,
      refundedCents: 0,
      paidCents: 0,
      clearingCents: 0,
      balanceCents: 207_980,
      refundDueCents: 0,
      depositCents: 103_990,
      dueDate: "2026-07-13",
      requiredToReserveCents: 103_990,
      status: "UNPAID",
      overdue: false,
      disputed: false,
      options: [
        { option: "DEPOSIT", amountCents: 103_990 },
        { option: "FULL", amountCents: 207_980 },
      ],
    });
  });

  it("wants the full price inside the window", () => {
    const money = tripMoney(facts(), "2026-07-15");
    expect(money.requiredToReserveCents).toBe(207_980);
    expect(money.options).toEqual([{ option: "FULL", amountCents: 207_980 }]);
  });

  it("shows a reserved trip's deposit, balance and an overdue balance", () => {
    const reserved = facts({ stage: "RESERVED", payments: [payment("p1", 103_990)] });
    const before = tripMoney(reserved, "2026-07-13");
    expect(before).toMatchObject({
      paidCents: 103_990,
      balanceCents: 103_990,
      status: "DEPOSIT_PAID",
      overdue: false,
      options: [{ option: "BALANCE", amountCents: 103_990 }],
    });
    expect(tripMoney(reserved, "2026-07-14").overdue).toBe(true);
    expect(
      tripMoney({ ...reserved, schedule: { ...reserved.schedule, payLater: true } }, "2026-07-14")
        .overdue
    ).toBe(false);
  });

  it("shows money that's still clearing without counting it as paid", () => {
    const clearing = facts({
      payments: [payment("p1", 103_990, { state: "PROCESSING", method: "BANK_DEBIT" })],
    });
    expect(tripMoney(clearing, "2026-07-01")).toMatchObject({
      clearingCents: 103_990,
      paidCents: 0,
      status: "UNPAID",
    });
  });

  it("offers nothing to pay while a payment is clearing", () => {
    const quoted = facts({
      payments: [payment("p1", 103_990, { state: "PROCESSING", method: "BANK_DEBIT" })],
    });
    expect(tripMoney(quoted, "2026-07-01").options).toEqual([]);
    const booked = facts({
      stage: "RESERVED",
      payments: [
        payment("p1", 103_990),
        payment("p2", 103_990, { state: "PROCESSING", method: "BANK_DEBIT" }),
      ],
    });
    expect(tripMoney(booked, "2026-07-14")).toMatchObject({
      paidCents: 103_990,
      clearingCents: 103_990,
      balanceCents: 103_990,
      options: [],
    });
    const cleared = facts({
      stage: "RESERVED",
      payments: [payment("p1", 103_990), payment("p2", 103_990, { state: "FAILED" })],
    });
    expect(tripMoney(cleared, "2026-07-14").options).toEqual([
      { option: "BALANCE", amountCents: 103_990 },
    ]);
  });

  it("counts an open dispute as paid but flags it, and takes off a lost one", () => {
    const paid = facts({ stage: "CONFIRMED", payments: [payment("p1", 207_980)] });
    expect(
      tripMoney({ ...paid, disputes: [dispute({ amountCents: 207_980 })] }, "2026-07-01")
    ).toMatchObject({
      paidCents: 207_980,
      status: "PAID",
      disputed: true,
    });
    const lost = {
      ...paid,
      disputes: [dispute({ amountCents: 207_980, status: "LOST", closedAt: new Date() })],
    };
    expect(tripMoney(lost, "2026-07-01")).toMatchObject({
      paidCents: 0,
      balanceCents: 207_980,
      status: "REFUNDED",
      disputed: false,
    });
  });

  it("flags a refund due when paid exceeds the total", () => {
    const over = facts({
      stage: "CONFIRMED",
      payments: [payment("p1", 207_980), payment("p2", 10_000)],
    });
    expect(tripMoney(over, "2026-07-01")).toMatchObject({
      refundDueCents: 10_000,
      balanceCents: 0,
      status: "OVERPAID",
      options: [],
    });
  });

  it("lowers the total by a refund credit, and reads partly refunded", () => {
    const credited = facts({
      stage: "COMPLETED",
      lines: [
        line("CHARTER", 200_000),
        line("SERVICE_FEE", 7_980),
        line("REFUND_CREDIT", -20_000, "r1"),
      ],
      payments: [payment("p1", 207_980)],
      refunds: [refund({ id: "r1", paymentId: "p1", amountCents: 20_000 })],
    });
    expect(tripMoney(credited, "2026-07-25")).toMatchObject({
      totalCents: 187_980,
      paidCents: 187_980,
      balanceCents: 0,
      refundDueCents: 0,
      status: "PARTLY_REFUNDED",
    });
  });

  it.each(["LOST", "CANCELLED"] as const)("owes nothing either way once %s", (stage) => {
    const closed = facts({ stage, closedAt: new Date(), payments: [payment("p1", 300_000)] });
    expect(tripMoney(closed, "2026-07-01")).toMatchObject({
      balanceCents: 0,
      refundDueCents: 0,
      options: [],
    });
    const unpaid = facts({ stage, closedAt: new Date() });
    expect(tripMoney(unpaid, "2026-07-01")).toMatchObject({ balanceCents: 0, overdue: false });
  });

  it("has no due date before a boat is on the trip", () => {
    const empty = facts({
      lines: [],
      schedule: { ...facts().schedule, firstStartLocalDate: null },
    });
    expect(tripMoney(empty, "2026-07-01")).toMatchObject({
      totalCents: 0,
      dueDate: null,
      depositCents: 0,
      requiredToReserveCents: 0,
      options: [],
    });
  });

  it("is the trip's standing on any day, plus what the day decides", () => {
    const reserved = facts({
      stage: "RESERVED",
      payments: [payment("p1", 103_990)],
      refunds: [refund({ id: "r1", paymentId: "p1", amountCents: 3_990 })],
      disputes: [dispute({})],
    });
    const standing = moneyStanding(reserved);
    expect(standing).not.toHaveProperty("overdue");
    for (const day of ["2024-01-01", "2026-07-14", "2031-12-31"]) {
      const { requiredToReserveCents: _r, overdue: _o, options: _p, ...rest } = tripMoney(reserved, day);
      expect(rest).toEqual(standing);
    }
    expect(tripMoney(reserved, "2024-01-01").overdue).toBe(false);
    expect(tripMoney(reserved, "2031-12-31").overdue).toBe(true);
  });
});

describe("payNowOf", () => {
  it("asks for the deposit when it's offered, else the first option, else nothing", () => {
    const deposit = { option: "DEPOSIT", amountCents: 51_995 } as const;
    const full = { option: "FULL", amountCents: 103_990 } as const;
    const balance = { option: "BALANCE", amountCents: 51_995 } as const;
    expect(payNowOf([full, deposit])).toEqual(deposit);
    expect(payNowOf([balance])).toEqual(balance);
    expect(payNowOf([])).toBeNull();
  });
});
