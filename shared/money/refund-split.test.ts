import { describe, expect, it } from "vitest";
import type { DisputeFact, PaymentFact, RefundFact } from "./types";
import {
  planRefund,
  refundablePayments,
  refundCreditCents,
  viaStripe,
  type RefundablePayment,
} from "./refund-split";

const day = (d: string) => new Date(`${d}T16:00:00Z`);

// KOS-1042 (PORTALS 8.1): the deposit by card on Oct 19, the balance by Zelle on Oct 30.
const card: RefundablePayment = {
  id: "card",
  method: "CARD",
  receivedAt: day("2026-10-19"),
  refundableCents: 166_904,
  blocked: false,
};
const zelle: RefundablePayment = {
  id: "zelle",
  method: "ZELLE",
  receivedAt: day("2026-10-30"),
  refundableCents: 166_904,
  blocked: false,
};
const paid = { paidCents: 333_808, totalCents: 333_808 };

describe("refundCreditCents", () => {
  it("lowers the price by the refund for a cancellation, goodwill or a price change", () => {
    for (const reason of ["CANCELLATION", "GOODWILL", "PRICE_CHANGE", "OTHER"] as const) {
      expect(
        refundCreditCents(reason, { refundCents: 10_000, paidBeforeCents: 50_000, totalBeforeCents: 50_000 })
      ).toBe(10_000);
    }
  });

  it("never lowers it for money paid twice or taken by mistake", () => {
    for (const reason of ["DUPLICATE", "MISTAKE"] as const) {
      expect(
        refundCreditCents(reason, { refundCents: 10_000, paidBeforeCents: 50_000, totalBeforeCents: 50_000 })
      ).toBe(0);
    }
  });

  it("leaves what was overpaid out, whatever the reason", () => {
    expect(
      refundCreditCents("GOODWILL", { refundCents: 10_000, paidBeforeCents: 56_000, totalBeforeCents: 50_000 })
    ).toBe(4_000);
  });

  it("refuses an amount that isn't whole cents", () => {
    expect(() =>
      refundCreditCents("DUPLICATE", { refundCents: 1.5, paidBeforeCents: 0, totalBeforeCents: 0 })
    ).toThrow();
  });
});

describe("planRefund", () => {
  it("takes the card first, then Zelle, and credits each in turn (everything back on a cancellation)", () => {
    const plan = planRefund({ amountCents: 333_808, reason: "CANCELLATION", ...paid, payments: [zelle, card] });
    expect(plan).toEqual({
      parts: [
        { paymentId: "card", amountCents: 166_904, viaStripe: true, creditCents: 166_904 },
        { paymentId: "zelle", amountCents: 166_904, viaStripe: false, creditCents: 166_904 },
      ],
      unplacedCents: 0,
      refundableCents: 333_808,
    });
  });

  it("gives back part from the card alone", () => {
    const plan = planRefund({ amountCents: 50_000, reason: "GOODWILL", ...paid, payments: [card, zelle] });
    expect(plan.parts).toEqual([{ paymentId: "card", amountCents: 50_000, viaStripe: true, creditCents: 50_000 }]);
  });

  it("takes the newest of each kind first", () => {
    const older = { ...card, id: "older", receivedAt: day("2026-10-01") };
    const newer = { ...card, id: "newer", receivedAt: day("2026-10-20"), refundableCents: 10_000 };
    const cash = { ...zelle, id: "cash", method: "CASH" as const, receivedAt: day("2026-10-25") };
    const check = { ...zelle, id: "check", method: "CHECK" as const, receivedAt: day("2026-10-28") };
    const plan = planRefund({
      amountCents: 200_000,
      reason: "DUPLICATE",
      paidCents: 600_000,
      totalCents: 300_000,
      payments: [older, cash, newer, check],
    });
    expect(plan.parts.map((p) => [p.paymentId, p.amountCents, p.creditCents])).toEqual([
      ["newer", 10_000, 0],
      ["older", 166_904, 0],
      ["check", 23_096, 0],
    ]);
  });

  it("orders payments with no date last, then by id, so the plan never changes between reads", () => {
    const a = { ...card, id: "a", receivedAt: null, refundableCents: 1_000 };
    const b = { ...card, id: "b", receivedAt: null, refundableCents: 1_000 };
    const plan = planRefund({ amountCents: 2_500, reason: "GOODWILL", paidCents: 4_000, totalCents: 4_000, payments: [b, card, a] });
    expect(plan.parts.map((p) => p.paymentId)).toEqual(["card"]);
    const later = planRefund({
      amountCents: 168_000,
      reason: "GOODWILL",
      paidCents: 168_904,
      totalCents: 168_904,
      payments: [b, card, a],
    });
    expect(later.parts.map((p) => [p.paymentId, p.amountCents])).toEqual([
      ["card", 166_904],
      ["a", 1_000],
      ["b", 96],
    ]);
  });

  it("skips blocked payments and ones with nothing left", () => {
    const disputed = { ...card, id: "disputed", receivedAt: day("2026-10-29"), blocked: true };
    const spent = { ...card, id: "spent", receivedAt: day("2026-10-28"), refundableCents: 0 };
    const plan = planRefund({ amountCents: 1_000, reason: "GOODWILL", ...paid, payments: [disputed, spent, zelle] });
    expect(plan.parts).toEqual([{ paymentId: "zelle", amountCents: 1_000, viaStripe: false, creditCents: 1_000 }]);
    expect(plan.refundableCents).toBe(166_904);
  });

  it("says how much has nowhere to go", () => {
    const plan = planRefund({ amountCents: 400_000, reason: "CANCELLATION", ...paid, payments: [card, zelle] });
    expect(plan.unplacedCents).toBe(66_192);
    expect(plan.parts.reduce((s, p) => s + p.amountCents, 0)).toBe(333_808);
  });

  it("plans nothing for nothing", () => {
    expect(planRefund({ amountCents: 0, reason: "GOODWILL", ...paid, payments: [card] })).toEqual({
      parts: [],
      unplacedCents: 0,
      refundableCents: 166_904,
    });
    expect(planRefund({ amountCents: -5, reason: "GOODWILL", ...paid, payments: [card] }).parts).toEqual([]);
  });

  it("credits the overpaid part of a refund as nothing, part by part", () => {
    // $100 total, $150 paid ($100 card + $50 Zelle): refunding $80 gives back the $50 overpaid first.
    const plan = planRefund({
      amountCents: 8_000,
      reason: "GOODWILL",
      paidCents: 15_000,
      totalCents: 10_000,
      payments: [
        { ...card, refundableCents: 10_000 },
        { ...zelle, refundableCents: 5_000 },
      ],
    });
    expect(plan.parts).toEqual([{ paymentId: "card", amountCents: 8_000, viaStripe: true, creditCents: 3_000 }]);
  });
});

describe("viaStripe", () => {
  it("is card, bank debit and pay over time", () => {
    expect([viaStripe("CARD"), viaStripe("BANK_DEBIT"), viaStripe("BNPL")]).toEqual([true, true, true]);
    expect([viaStripe("ZELLE"), viaStripe("CASH"), viaStripe(null)]).toEqual([false, false, false]);
  });
});

describe("refundablePayments", () => {
  const pay = (id: string, p: Partial<PaymentFact> = {}): PaymentFact => ({
    id,
    amountCents: 10_000,
    state: "SUCCEEDED",
    method: "CARD",
    receivedAt: day("2026-10-19"),
    stripeFeeCents: null,
    ...p,
  });
  const refund = (paymentId: string, amountCents: number, r: Partial<RefundFact> = {}): RefundFact => ({
    id: `r-${paymentId}`,
    paymentId,
    kind: "REFUND",
    amountCents,
    status: "SUCCEEDED",
    refundedAt: null,
    createdAt: day("2026-10-20"),
    ...r,
  });
  const dispute = (paymentId: string, status: DisputeFact["status"]): DisputeFact => ({
    id: `d-${paymentId}`,
    paymentId,
    amountCents: 10_000,
    status,
    closedAt: null,
  });

  it("lists succeeded payments with what's left of each", () => {
    const list = refundablePayments(
      {
        payments: [pay("card"), pay("zelle", { method: "ZELLE" }), pay("failed", { state: "FAILED" })],
        refunds: [refund("card", 4_000)],
        disputes: [],
      },
      new Set(["card"])
    );
    expect(list.map((p) => [p.id, p.refundableCents, p.blocked])).toEqual([
      ["card", 6_000, false],
      ["zelle", 10_000, false],
    ]);
  });

  it("blocks a card payment with no Stripe link, and one with a dispute open", () => {
    const list = refundablePayments(
      {
        payments: [pay("unlinked"), pay("disputed"), pay("won")],
        refunds: [],
        disputes: [dispute("disputed", "OPEN"), dispute("won", "WON")],
      },
      new Set(["disputed", "won"])
    );
    expect(list.map((p) => [p.id, p.blocked])).toEqual([
      ["unlinked", true],
      ["disputed", true],
      ["won", false],
    ]);
  });
});
