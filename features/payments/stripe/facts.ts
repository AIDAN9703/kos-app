import type Stripe from "stripe";
import type { StripeFacts } from "../payment.types";

/**
 * Stripe's objects in our terms. Pure: no SDK calls, safe to test with plain
 * objects. The status maps live in payment.types.ts (use cases need them too).
 */
export { mapDisputeStatus, mapRefundStatus } from "../payment.types";

type StripeMethod = StripeFacts["method"];

/** The id of an expandable field, expanded or not. */
export function idOf(value: string | { id: string } | null | undefined): string | null {
  if (value == null) return null;
  return typeof value === "string" ? value : value.id;
}

/** card, link and the wallets (which Stripe reports as card) → CARD; US bank debit → BANK_DEBIT; Affirm, Klarna and the like → BNPL. */
export function methodOf(type: string | null | undefined): StripeMethod | null {
  if (!type) return null;
  if (type === "card" || type === "link") return "CARD";
  if (
    type === "us_bank_account" ||
    type === "acss_debit" ||
    type === "sepa_debit" ||
    type === "bacs_debit"
  ) {
    return "BANK_DEBIT";
  }
  if (type === "affirm" || type === "klarna" || type === "afterpay_clearpay" || type === "zip") {
    return "BNPL";
  }
  return null;
}

/** A payment intent's charge facts, retrieved with latest_charge.balance_transaction expanded. */
export interface ChargeFacts {
  status: Stripe.PaymentIntent.Status;
  chargeId: string | null;
  stripeFeeCents: number | null;
  stripeMethodType: string | null;
  method: StripeMethod | null;
  /** When the money landed: the balance transaction, else the charge. */
  receivedAt: Date | null;
}

export function chargeFacts(intent: Stripe.PaymentIntent): ChargeFacts {
  const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  const balance =
    charge && typeof charge.balance_transaction === "object" ? charge.balance_transaction : null;
  // A charge says how it was paid; before there is one, a single-method intent does.
  const type =
    charge?.payment_method_details?.type ??
    (intent.payment_method_types.length === 1 ? intent.payment_method_types[0] : null);
  const at = balance?.created ?? charge?.created ?? null;
  return {
    status: intent.status,
    chargeId: charge?.id ?? null,
    stripeFeeCents: balance ? balance.fee : null,
    stripeMethodType: type,
    method: methodOf(type),
    receivedAt: at === null ? null : new Date(at * 1000),
  };
}

/**
 * A session retrieved with payment_intent.latest_charge.balance_transaction
 * expanded, in our terms. Pure.
 * - paid: Stripe says the session is paid (a card at once, a bank debit once it clears)
 * - failed: the intent gave up (a bank debit that bounced: async_payment_failed)
 * - processing: anything else, a completed bank debit still clearing
 * The session's status (open, expired) is the caller's to check first.
 */
export function stripeFacts(session: Stripe.Checkout.Session): StripeFacts {
  const intent = typeof session.payment_intent === "object" ? session.payment_intent : null;
  const charge = intent ? chargeFacts(intent) : null;
  const paid =
    session.payment_status === "paid" || session.payment_status === "no_payment_required";
  const failed =
    !paid && (intent?.status === "requires_payment_method" || intent?.status === "canceled");
  const outcome: StripeFacts["outcome"] = paid ? "paid" : failed ? "failed" : "processing";
  return {
    outcome,
    amountCents: session.amount_total ?? intent?.amount_received ?? intent?.amount ?? 0,
    paymentIntentId: idOf(session.payment_intent),
    chargeId: charge?.chargeId ?? null,
    stripeFeeCents: outcome === "paid" ? (charge?.stripeFeeCents ?? null) : null,
    // A payment still clearing is a bank debit (4.2).
    method: outcome === "processing" ? "BANK_DEBIT" : (charge?.method ?? "CARD"),
    stripeMethodType: charge?.stripeMethodType ?? null,
    receivedAt: outcome === "paid" ? (charge?.receivedAt ?? null) : null,
  };
}
