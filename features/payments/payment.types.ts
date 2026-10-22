import type { disputes, payments, refunds } from "@/database/schema";
import type { ReserveOutcome } from "@/features/trips/trip.types";
import type { DisputeStatus, RefundStatus } from "@/shared/domain/values";

export type PaymentRow = typeof payments.$inferSelect;
export type RefundRow = typeof refunds.$inferSelect;
export type DisputeRow = typeof disputes.$inferSelect;

/** Who asked to fulfill a checkout (ARCHITECTURE 4.2). The daily reconcile counts as the sweeper. */
export type FulfillSource = "webhook" | "return" | "legacy_return" | "sweeper";

/**
 * What fulfillCheckoutFlow found or did. Only "recorded" made a change, and
 * "failed" when the bank debit's failure was news.
 */
export type FulfillOutcome =
  | { kind: "unknown_session" }
  | { kind: "open"; tripId: string }
  | { kind: "expired"; tripId: string | null }
  | { kind: "failed"; tripId: string; paymentId: string }
  | { kind: "already"; tripId: string; paymentId: string }
  | { kind: "recorded"; tripId: string; paymentId: string; reserve: ReserveOutcome | "clearing" };

/** A Checkout Session's outcome in our terms (stripeFacts, pure). */
export interface StripeFacts {
  outcome: "paid" | "processing" | "failed";
  amountCents: number;
  paymentIntentId: string | null;
  chargeId: string | null;
  stripeFeeCents: number | null;
  method: "CARD" | "BANK_DEBIT" | "BNPL";
  stripeMethodType: string | null;
  receivedAt: Date | null;
}

/**
 * A Stripe refund's status in our terms. One still being processed (or
 * waiting on the customer) is PENDING.
 *
 * It lives here, not in stripe/facts.ts (which re-exports it), because the
 * use cases that read Stripe's refunds and disputes may not import the
 * stripe/ integration folder.
 */
export function mapRefundStatus(s: string | null): RefundStatus {
  switch (s) {
    case "succeeded":
      return "SUCCEEDED";
    case "failed":
      return "FAILED";
    case "canceled":
      return "CANCELLED";
    default:
      return "PENDING";
  }
}

/**
 * ARCHITECTURE 4.7: needs_response, under_review and the warning_ ones are
 * OPEN; won, warning_closed and prevented are WON; lost is LOST. A string,
 * since the SDK's types don't list every status Stripe sends.
 */
export function mapDisputeStatus(s: string): DisputeStatus {
  if (s === "lost") return "LOST";
  if (s === "won" || s === "warning_closed" || s === "prevented") return "WON";
  return "OPEN";
}
