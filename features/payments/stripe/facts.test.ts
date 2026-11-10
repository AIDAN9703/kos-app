import type Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { mapDisputeStatus, mapRefundStatus } from "../payment.types";
import { chargeFacts, idOf, methodOf, stripeFacts } from "./facts";

/** Just the fields stripeFacts reads, cast to Stripe's types. */
function intent(p: {
  status?: string;
  type?: string | null;
  methodTypes?: string[];
  fee?: number | null;
  chargeCreated?: number;
  balanceCreated?: number;
  charge?: boolean;
}): Stripe.PaymentIntent {
  const balance =
    p.fee === undefined || p.fee === null
      ? null
      : { id: "txn_1", fee: p.fee, created: p.balanceCreated ?? 1_760_000_100 };
  const charge =
    p.charge === false
      ? null
      : {
          id: "ch_1",
          created: p.chargeCreated ?? 1_760_000_000,
          balance_transaction: balance,
          payment_method_details: p.type === null ? null : { type: p.type ?? "card" },
        };
  return {
    id: "pi_1",
    status: p.status ?? "succeeded",
    amount: 50_000,
    amount_received: 50_000,
    payment_method_types: p.methodTypes ?? ["card", "us_bank_account"],
    latest_charge: charge,
  } as unknown as Stripe.PaymentIntent;
}

function session(p: {
  paymentStatus: string;
  amountTotal?: number | null;
  intent?: Stripe.PaymentIntent | string | null;
}): Stripe.Checkout.Session {
  return {
    id: "cs_1",
    status: "complete",
    payment_status: p.paymentStatus,
    amount_total: p.amountTotal === undefined ? 50_000 : p.amountTotal,
    payment_intent: p.intent === undefined ? intent({}) : p.intent,
  } as unknown as Stripe.Checkout.Session;
}

describe("stripeFacts", () => {
  it("reads a paid card checkout: intent, charge, fee, method and when the money landed", () => {
    expect(stripeFacts(session({ paymentStatus: "paid", intent: intent({ fee: 1_480 }) }))).toEqual(
      {
        outcome: "paid",
        amountCents: 50_000,
        paymentIntentId: "pi_1",
        chargeId: "ch_1",
        stripeFeeCents: 1_480,
        method: "CARD",
        stripeMethodType: "card",
        receivedAt: new Date(1_760_000_100 * 1000),
      }
    );
  });

  it("falls back to the charge's time when the balance transaction isn't settled", () => {
    const facts = stripeFacts(session({ paymentStatus: "paid", intent: intent({ fee: null }) }));
    expect(facts.stripeFeeCents).toBeNull();
    expect(facts.receivedAt).toEqual(new Date(1_760_000_000 * 1000));
  });

  it("calls a completed, unpaid bank debit processing, with no fee or received time", () => {
    const facts = stripeFacts(
      session({
        paymentStatus: "unpaid",
        intent: intent({ status: "processing", type: "us_bank_account", fee: 500 }),
      })
    );
    expect(facts).toMatchObject({
      outcome: "processing",
      method: "BANK_DEBIT",
      stripeMethodType: "us_bank_account",
      stripeFeeCents: null,
      receivedAt: null,
    });
  });

  it("calls a debit whose intent gave up failed", () => {
    for (const status of ["requires_payment_method", "canceled"]) {
      const facts = stripeFacts(
        session({ paymentStatus: "unpaid", intent: intent({ status, type: "us_bank_account" }) })
      );
      expect(facts.outcome).toBe("failed");
    }
  });

  it("sorts BNPL, Link and wallets", () => {
    expect(
      stripeFacts(session({ paymentStatus: "paid", intent: intent({ type: "klarna" }) })).method
    ).toBe("BNPL");
    expect(
      stripeFacts(session({ paymentStatus: "paid", intent: intent({ type: "link" }) })).method
    ).toBe("CARD");
  });

  it("uses a single-method intent's type when there is no charge yet", () => {
    const facts = stripeFacts(
      session({
        paymentStatus: "unpaid",
        intent: intent({ status: "processing", charge: false, methodTypes: ["us_bank_account"] }),
      })
    );
    expect(facts).toMatchObject({
      outcome: "processing",
      chargeId: null,
      stripeMethodType: "us_bank_account",
    });
  });

  it("copes with an intent that wasn't expanded", () => {
    const facts = stripeFacts(
      session({ paymentStatus: "paid", intent: "pi_9", amountTotal: null })
    );
    expect(facts).toMatchObject({
      outcome: "paid",
      paymentIntentId: "pi_9",
      chargeId: null,
      method: "CARD",
      amountCents: 0,
      receivedAt: null,
    });
  });
});

describe("chargeFacts", () => {
  it("names no method for a type the app doesn't sort", () => {
    expect(chargeFacts(intent({ type: "wechat_pay" })).method).toBeNull();
  });
});

describe("methodOf and idOf", () => {
  it("maps Stripe's method types", () => {
    expect(methodOf("card")).toBe("CARD");
    expect(methodOf("us_bank_account")).toBe("BANK_DEBIT");
    expect(methodOf("affirm")).toBe("BNPL");
    expect(methodOf(null)).toBeNull();
  });
  it("reads an expandable id", () => {
    expect(idOf("pi_1")).toBe("pi_1");
    expect(idOf({ id: "pi_2" })).toBe("pi_2");
    expect(idOf(null)).toBeNull();
  });
});

describe("mapRefundStatus", () => {
  it("is PENDING until Stripe settles it", () => {
    expect(mapRefundStatus("succeeded")).toBe("SUCCEEDED");
    expect(mapRefundStatus("failed")).toBe("FAILED");
    expect(mapRefundStatus("canceled")).toBe("CANCELLED");
    expect(mapRefundStatus("pending")).toBe("PENDING");
    expect(mapRefundStatus("requires_action")).toBe("PENDING");
    expect(mapRefundStatus(null)).toBe("PENDING");
  });
});

describe("mapDisputeStatus", () => {
  it("follows 4.7", () => {
    for (const s of [
      "needs_response",
      "under_review",
      "warning_needs_response",
      "warning_under_review",
    ]) {
      expect(mapDisputeStatus(s)).toBe("OPEN");
    }
    for (const s of ["won", "warning_closed", "prevented"]) expect(mapDisputeStatus(s)).toBe("WON");
    expect(mapDisputeStatus("lost")).toBe("LOST");
  });
});
