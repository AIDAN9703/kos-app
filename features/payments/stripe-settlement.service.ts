import "server-only";

import Stripe from "stripe";
import { eq, inArray } from "drizzle-orm";

import { db, withTransaction } from "@/database/db";
import { bookings, bookingPricing, boats } from "@/database/schema";
import type { Payment, PaymentStatus } from "@/database/types";
import { BOOKING_EVENT_TYPES } from "@/features/bookings/booking-events.constants";
import type { BookingAddOn } from "@/features/bookings/booking.types";
import { alertTeam } from "@/features/bookings/lib/team-alerts";
import { bookingEventsService } from "@/features/bookings/services/booking-events.service";
import { bookingService } from "@/features/bookings/services/booking.service";
import {
  confirmPaidBooking,
  lockBoatsOf,
  type ConfirmOutcome,
} from "@/features/bookings/services/confirm-paid-booking.service";
import { fulfillInstantCheckoutSession } from "@/features/bookings/services/instant-checkout-fulfillment.service";
import * as ownerPayouts from "@/features/owner-accounts/owner-payouts.service";
import { netPaidCents, paymentService } from "@/features/payments/payment.service";
import { allocateRefunds, splitWithPriority } from "@/features/payments/refund-allocation";
import {
  claimStripeEvent,
  markStripeEventFailed,
  markStripeEventIgnored,
  markStripeEventProcessed,
} from "@/features/payments/stripe-event.service";
import config from "@/shared/lib/config";
import { UserFacingError } from "@/shared/lib/errors";
import { sendPaymentReceivedEmail } from "@/shared/lib/services/email.service";
import { getStripe } from "@/shared/lib/services/stripe.service";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";

/**
 * Settling card payments with Stripe. A paid checkout is recorded by ONE
 * function, fulfillCheckoutSession, which the webhook and the payment-success
 * page both call. Server-only and not access-checked: payments.data.ts
 * verifies the caller first (Stripe's signature, or a real checkout session id).
 *
 * Every handler is safe to run twice: Stripe delivers at least once, retries
 * for days, and doesn't guarantee order. Refunds and disputes re-read the
 * truth from Stripe rather than trusting one event's numbers.
 */

// ============================================================================
// WEBHOOK
// ============================================================================

/**
 * The event, when its signature matches one of our webhook secrets;
 * otherwise null. Both modes' secrets are accepted because Stripe's test and
 * live endpoints can point at the same URL: a genuine event from the other
 * mode is then acknowledged and ignored (processStripeEvent), rather than
 * rejected and retried for days. The Connect secrets belong to the second
 * endpoint at the same URL, for events on owners' connected accounts.
 */
export function verifyWebhookSignature(body: string, signature: string): Stripe.Event | null {
  const secrets = [
    config.stripeWebhookSecret,
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_LIVE_WEBHOOK_SECRET,
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
    process.env.STRIPE_LIVE_CONNECT_WEBHOOK_SECRET,
  ].filter((s, i, all): s is string => Boolean(s) && all.indexOf(s) === i);

  for (const secret of secrets) {
    try {
      return getStripe().webhooks.constructEvent(body, signature, secret);
    } catch {
      // Try the next secret
    }
  }
  console.error("[Webhook] Signature verification failed");
  return null;
}

/**
 * Settle one verified webhook event, once. Throws so Stripe retries when our
 * records didn't update, or when another delivery of the same event is still
 * being handled.
 */
export async function processStripeEvent(event: Stripe.Event): Promise<void> {
  // Live keys take live events only, test keys test events only: a test
  // payment must never confirm a real booking.
  if (event.livemode !== config.stripeLive) {
    const reason = `Ignored: ${event.livemode ? "live" : "test"}-mode event on a ${config.stripeLive ? "live" : "test"} deployment`;
    console.warn(`[Webhook] ${event.type} ${event.id} — ${reason}`);
    await markStripeEventIgnored(event, reason);
    return;
  }

  const claim = await claimStripeEvent(event);
  if (claim === "already_processed") {
    console.log(`[Webhook] ${event.type} ${event.id} already processed — skipping`);
    return;
  }
  if (claim === "in_progress") {
    throw new UserFacingError("This event is already being processed", 409);
  }

  console.log(`[Webhook] ${event.type} (id: ${event.id})`);
  try {
    await dispatch(event);
    await markStripeEventProcessed(event.id);
  } catch (error) {
    await markStripeEventFailed(event.id, error).catch((e) =>
      console.error("[Webhook] Recording the failure failed:", e)
    );
    throw error;
  }
}

async function dispatch(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      // Card payments are paid by now. A bank debit completes the session
      // first and pays days later (async_payment_succeeded / _failed).
      if (session.payment_status === "unpaid") {
        await paymentService.setStatusForSession(session.id, ["PENDING"], "PROCESSING");
        console.log(`[Webhook] Session ${session.id} completed, payment still processing`);
        return;
      }
      await fulfillCheckoutSession(session);
      return;
    }
    case "checkout.session.async_payment_succeeded":
      await fulfillCheckoutSession(event.data.object);
      return;
    case "checkout.session.async_payment_failed":
      await handleCheckoutPaymentFailed(event.data.object);
      return;
    case "checkout.session.expired":
      // The guest walked away; the link's pending rows are void.
      await paymentService.setStatusForSession(event.data.object.id, ["PENDING"], "CANCELLED");
      return;
    case "charge.refunded":
    case "refund.created":
    case "refund.updated":
    case "refund.failed":
      await syncRefunds(intentIdOf(event.data.object.payment_intent));
      return;
    case "charge.dispute.created":
      await handleDispute(event.data.object, "opened");
      return;
    case "charge.dispute.closed":
      await handleDispute(event.data.object, "closed");
      return;
    // Owners' connected accounts (Stripe Connect): direct deposit setup and bank deposits.
    case "account.updated":
      await ownerPayouts.syncByStripeAccount(event.data.object.id);
      return;
    case "account.application.deauthorized":
      if (event.account) await ownerPayouts.disconnectStripeAccount(event.account);
      return;
    case "payout.failed":
      if (event.account) await ownerPayouts.handleBankPayoutFailed(event.account, event.data.object);
      return;
    default:
      console.log(`[Webhook] Unhandled event type: ${event.type}`);
  }
}

function intentIdOf(value: string | Stripe.PaymentIntent | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

// ============================================================================
// CHECKOUT — paid (one function for every checkout flow)
// ============================================================================

/**
 * THE way a paid Checkout session is recorded, for every flow (Stripe's
 * "fulfill orders" pattern): the webhook and the payment-success page both
 * call it, as often and as concurrently as they like. The session's payment
 * rows are settled and its bookings booked in one transaction, and only rows
 * still waiting are settled, so exactly one call records the payment and
 * tells the guest and the team; every other call finds it done. A disputed
 * or refunded row is never counted as paid again, and a failure rolls it
 * all back for Stripe's retry. Returns the booking the guest paid from (the
 * party's lead), or null when the session is nobody's we know.
 */
export async function fulfillCheckoutSession(session: Stripe.Checkout.Session): Promise<string | null> {
  const paymentIntentId = intentIdOf(session.payment_intent);
  let leadId: string | null;
  if (session.metadata?.bookingType === "INSTANT_BOOK") {
    // Instant Book creates its booking and payment together; whichever call
    // creates them sends the email and the alert.
    const existing = await paymentService.getPaymentByStripeCheckoutSessionId(session.id);
    const result = await fulfillInstantCheckoutSession(session, existing);
    if (result.status === "skipped") console.error(`[Checkout] Instant booking ${session.id} skipped: ${result.reason}`);
    leadId = result.status === "skipped" ? null : result.bookingId;
  } else {
    const recorded = await recordCheckoutPayment(session, paymentIntentId);
    // Refund events that arrived before the payment was recorded found nothing
    // to attach to; the call that records it picks those refunds up.
    if (recorded?.outcomes && paymentIntentId) await syncRefunds(paymentIntentId);
    if (recorded?.outcomes) await announcePayment(session, recorded.leadId, recorded.outcomes);
    leadId = recorded?.leadId ?? null;
  }
  if (paymentIntentId) await paymentService.backfillIntentForSession(session.id, paymentIntentId);
  await splitOwnerShares(session.id, paymentIntentId);
  return leadId;
}

/**
 * Settles the session's payment and books what it paid for, in one
 * transaction. `outcomes` is null when another call already recorded it.
 */
async function recordCheckoutPayment(
  session: Stripe.Checkout.Session,
  paymentIntentId: string | null
): Promise<{ leadId: string; outcomes: Map<string, ConfirmOutcome> | null } | null> {
  const rows = await paymentService.getPaymentsByStripeCheckoutSessionId(session.id);
  // Legacy Payment Links (no longer created) keep their row on the link.
  const paymentLinkId =
    typeof session.payment_link === "string" ? session.payment_link : (session.payment_link?.id ?? null);
  const linkRow =
    rows.length === 0 && paymentLinkId ? await paymentService.getPaymentByStripePaymentLinkId(paymentLinkId) : null;
  const leadId = session.metadata?.bookingId || rows[0]?.payableId || linkRow?.payableId || null;
  if (!leadId) {
    console.warn("[Checkout] No booking for checkout session", session.id);
    return null;
  }

  return withTransaction(async () => {
    let settled: Payment[] = [];
    if (rows.length > 0) {
      settled = await paymentService.settleWaitingRows({ checkoutSessionId: session.id }, paymentIntentId);
    } else if (linkRow) {
      settled = await paymentService.settleWaitingRows({ paymentId: linkRow.id }, paymentIntentId);
      if (settled.length > 0) {
        await paymentService.updatePayment(linkRow.id, { stripeCheckoutSessionId: session.id });
      } else if (linkRow.stripeCheckoutSessionId !== session.id) {
        // A Payment Link can be paid more than once: this is another payment.
        settled = [
          await paymentService.createPayment({
            payableType: "BOOKING",
            payableId: linkRow.payableId,
            paymentType: "PARTIAL",
            amountCents: session.amount_total ?? 0,
            currency: (session.currency ?? "usd").toUpperCase(),
            status: "SUCCEEDED",
            paymentMethodType: "STRIPE_LINK",
            stripePaymentIntentId: paymentIntentId ?? undefined,
            stripeCheckoutSessionId: session.id,
            stripePaymentLinkId: paymentLinkId ?? undefined,
            processedAt: new Date(),
          }),
        ];
      }
    }
    if (settled.length === 0) return { leadId, outcomes: null };

    // Book what was paid for: the boats on this payment and the rest of
    // their party (a boat with no deposit has no row in deposit mode, but its
    // slot is just as sold). A boat taken out of the party isn't booked.
    const toBook = new Set<string>([leadId, ...settled.map((p) => p.payableId)]);
    for (const id of await bookingService.getPartyIds(leadId, { active: true })) toBook.add(id);
    const outcomes = new Map<string, ConfirmOutcome>();
    // Payments landing at once for the same boat take turns, so each one's
    // calendar check sees the other's booking (the database rule alone misses turnaround).
    await lockBoatsOf([...toBook]);
    for (const id of toBook) outcomes.set(id, await confirmPaidBooking(id, "Payment received"));
    console.log(
      `[Checkout] ${session.id}: ${[...outcomes.entries()].map(([id, o]) => `${id}=${o}`).join(", ")}`
    );
    return { leadId, outcomes };
  });
}

const PAYMENT_KIND_LABELS: Record<string, string> = {
  DEPOSIT: "Deposit",
  PARTIAL: "Remaining balance",
  FULL_PAYMENT: "Full payment",
};

/**
 * The guest's "payment received" email (only when everything it paid for
 * is booked) and ONE team alert, which says plainly when a booking couldn't
 * be confirmed. Sent once, by the call that recorded the payment.
 */
async function announcePayment(
  session: Stripe.Checkout.Session,
  leadId: string,
  outcomes: Map<string, ConfirmOutcome>
): Promise<void> {
  const problems = [...outcomes.values()].filter((o) => o === "held" || o === "not_bookable");
  const booking = await bookingService.getBookingById(leadId);
  if (!booking) return;
  const money = await bookingService.getPartyMoney(leadId, session.id);
  if (problems.length === 0) {
    await sendPaymentReceivedEmail(booking, money).catch((e) =>
      console.warn("[Checkout] Payment received email failed:", e)
    );
  }
  const currency = (session.currency ?? "usd").toUpperCase();
  await alertTeam({
    subject:
      problems.length > 0
        ? `⚠ Payment needs attention — ${booking.customerName}`
        : `Payment received — ${booking.customerName}${booking.boatName ? ` · ${booking.boatName}` : ""}`,
    heading:
      problems.length > 0 ? "Payment received, but the booking couldn't be confirmed" : "Payment received (card)",
    booking,
    extraLines: [
      {
        label: "Amount",
        value: session.amount_total != null ? formatCentsAsCurrency(session.amount_total, { currency }) : null,
      },
      { label: "Type", value: PAYMENT_KIND_LABELS[session.metadata?.paymentRecordType ?? ""] ?? "Payment" },
      { label: "Boats", value: money.boats > 1 ? `${money.boats} (charter party)` : null },
    ],
    note:
      problems.length > 0
        ? "The money is captured, but the date was taken (by another booking, a block or an imported calendar event), or the booking was cancelled. Resolve it on the booking page and refund if needed. The guest wasn't emailed."
        : "The guest was told their payment was received and that the team will confirm. Click Confirm booking on the booking page to send their confirmation.",
  });
}

/**
 * Once a guest's payment is settled and its bookings are booked, each
 * direct deposit owner's share moves into their Stripe account, held until
 * the day after the trip. Idempotent (one split per payment) and never
 * throws: the webhook and the success page both call it.
 */
async function splitOwnerShares(sessionId: string, paymentIntentId: string | null) {
  try {
    let ids = (await paymentService.getPaymentsByStripeCheckoutSessionId(sessionId)).map((p) => p.id);
    if (ids.length === 0 && paymentIntentId) {
      const byIntent = await paymentService.getPaymentByStripeIntentId(paymentIntentId);
      if (byIntent) ids = [byIntent.id];
    }
    await ownerPayouts.splitGuestPayments(ids);
  } catch (error) {
    console.error(`[Payouts] Owner shares for ${sessionId} weren't moved:`, error);
  }
}

/** A bank debit that didn't go through: the rows fail and the team hears about it. */
async function handleCheckoutPaymentFailed(session: Stripe.Checkout.Session) {
  const failed = await paymentService.setStatusForSession(session.id, ["PENDING", "PROCESSING"], "FAILED");
  const bookingId = session.metadata?.bookingId || failed[0]?.payableId;
  const booking = bookingId ? await bookingService.getBookingById(bookingId) : null;
  await alertTeam({
    subject: `Payment failed — ${booking?.customerName ?? session.customer_details?.name ?? "a customer"}`,
    heading: "A bank payment didn't go through",
    booking,
    extraLines: [
      {
        label: "Amount",
        value:
          session.amount_total != null
            ? formatCentsAsCurrency(session.amount_total, { currency: (session.currency ?? "usd").toUpperCase() })
            : null,
      },
    ],
    note: "The booking was not confirmed by this payment. Send the customer a new payment link.",
  });
}

// ============================================================================
// REFUNDS
// ============================================================================

const REFUND_STATUS: Record<string, PaymentStatus> = {
  succeeded: "SUCCEEDED",
  pending: "PENDING",
  requires_action: "PENDING",
  failed: "FAILED",
  canceled: "CANCELLED",
};

/** Refunds that are giving (or have given) money back. */
const isLiveRefund = (refund: Stripe.Refund) =>
  refund.status === "succeeded" || refund.status === "pending" || refund.status === "requires_action";

/**
 * Bring our refund rows for one payment in line with Stripe. Stripe's list of
 * refunds is the truth: each refund becomes one REFUND row per charge row (a
 * charter party's payment is shared across its boats), keyed by the refund
 * id, so a repeated or out-of-order event changes nothing and a refund that
 * fails later is marked failed. Refunds are issued in the Stripe Dashboard.
 *
 * A refund never cancels a trip by itself (rule 9.2). When the whole payment
 * has been given back and a trip it paid for (or a party sibling) kept no
 * money but is still on, the team is told once, so staff can cancel it if
 * it's off.
 */
async function syncRefunds(paymentIntentId: string | null) {
  if (!paymentIntentId) {
    console.warn("[Webhook] Refund event without a payment intent");
    return;
  }
  const chargeRows = await paymentService.getChargeRowsForIntent(paymentIntentId);
  if (chargeRows.length === 0) {
    console.warn(`[Webhook] Refund for intent ${paymentIntentId}, which pays for nothing we know`);
    return;
  }

  const paidFor = [...new Set(chargeRows.filter((r) => r.payableType === "BOOKING").map((r) => r.payableId))];
  const weights = chargeRows.map((row) => Number(row.amountCents));
  const chargedCents = weights.reduce((sum, w) => sum + w, 0);
  let refundedCents = 0;

  // The refund rows and the "tell the team" decision land together, with the
  // bookings locked: a sync that fails rolls back, so Stripe's retry still
  // sees the money go, and Stripe's events for one refund (which arrive
  // together) run one after the other, so only one of them tells the team.
  const alert = await withTransaction(async () => {
    for (const id of paidFor) await bookingService.lockForUpdate(id);
    // Stripe's list is read only once the bookings are locked, so a sync that
    // waited its turn never writes an older list over a newer one.
    const refunds = (
      await getStripe().refunds.list({ payment_intent: paymentIntentId, limit: 100 }).autoPagingToArray({ limit: 1000 })
    ).sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
    refundedCents = refunds.filter((r) => r.status === "succeeded").reduce((sum, r) => sum + r.amount, 0);

    // Rows written before refunds were keyed by id (they held Stripe's running
    // total, so a second partial refund counted twice). Stripe's list replaces them.
    await paymentService.deleteUnkeyedRefundRows(paymentIntentId);

    const keptBefore = await paymentService.getPaidCentsByBooking(paidFor);
    // A boat cancelled out of the party takes the refund before the boats still sailing.
    const statuses = new Map(
      (
        await db
          .select({ id: bookings.id, status: bookings.bookingStatus })
          .from(bookings)
          .where(inArray(bookings.id, [...new Set(chargeRows.map((r) => r.payableId))]))
      ).map((b) => [b.id, b.status])
    );
    const cancelledFirst = chargeRows.map((row) => statuses.get(row.payableId) === "CANCELLED");
    const live = refunds.filter(isLiveRefund);
    const liveShares = new Map(
      allocateRefunds(weights, live.map((r) => r.amount), cancelledFirst).map((s, i) => [live[i].id, s])
    );

    for (const refund of refunds) {
      const shares = liveShares.get(refund.id) ?? splitWithPriority(refund.amount, weights, cancelledFirst);
      const status = REFUND_STATUS[refund.status ?? ""] ?? "PENDING";
      for (const [i, row] of chargeRows.entries()) {
        if (shares[i] > 0) {
          await paymentService.upsertRefund({
            refundedPayment: row,
            stripeRefundId: refund.id,
            amountCents: shares[i],
            status,
            processedAt: new Date(refund.created * 1000),
            notes: refund.reason ? `Stripe refund (${refund.reason.replace(/_/g, " ")})` : "Stripe refund",
          });
        } else {
          await paymentService.deleteRefundShare(refund.id, row.id);
        }
      }
    }

    console.log(`[Webhook] Refunds synced for ${paymentIntentId}: ${refundedCents} of ${chargedCents} cents refunded`);
    if (refundedCents < chargedCents) return null;
    // Only the sync that took the last of the money back tells the team;
    // Stripe's other events for the same refund find nothing left to take.
    const keptAfter = await paymentService.getPaidCentsByBooking(paidFor);
    if (!paidFor.some((id) => (keptBefore.get(id) ?? 0) > 0 && keptAfter.get(id) === 0)) return null;

    const candidates = new Set(paidFor);
    for (const id of [...candidates]) {
      for (const sibling of await bookingService.getPartyIds(id)) candidates.add(sibling);
    }
    const stillOn: { id: string; booked: boolean }[] = [];
    for (const id of candidates) {
      const [booking] = await db
        .select({ status: bookings.bookingStatus, start: bookings.startDateTime, end: bookings.endDateTime })
        .from(bookings)
        .where(eq(bookings.id, id))
        .limit(1);
      if (booking?.status !== "PROPOSED" && booking?.status !== "BOOKED") continue;
      // A refund after the trip sailed is a goodwill refund: the charter (and
      // the owner's pay for it) stands. The team settles anything else by hand.
      const tripEnd = booking.end ?? booking.start;
      if (tripEnd && tripEnd.getTime() < Date.now()) continue;
      if (netPaidCents(await paymentService.getBookingPayments(id)) > 0) continue;
      stillOn.push({ id, booked: booking.status === "BOOKED" });
    }
    if (stillOn.length === 0) return null;
    return { stillOn, booking: await bookingService.getBookingById(stillOn[0].id) };
  });
  if (!alert) return;

  // Cancelling is the staff's call; their cancel also closes the trip's
  // payment links and pulls back any owner pay still held.
  const { stillOn, booking } = alert;
  await alertTeam({
    subject: `⚠ Payment fully refunded — ${booking?.customerName ?? paymentIntentId}`,
    heading: `Payment fully refunded, and the trip is still ${stillOn.some((t) => t.booked) ? "booked" : "open"}`,
    booking,
    extraLines: [
      { label: "Refunded", value: formatCentsAsCurrency(refundedCents, { currency: chargeRows[0].currency }) },
      { label: "Boats", value: stillOn.length > 1 ? `${stillOn.length} (charter party)` : null },
    ],
    note: "A refund doesn't cancel the trip. If the trip is off, cancel it on the booking page: that frees the date, closes its payment links and pulls back any owner pay still held.",
  });
}

// ============================================================================
// DISPUTES (chargebacks)
// ============================================================================

const DISPUTE_RESOLVED_FOR_US = new Set(["won", "warning_closed", "prevented"]);

/**
 * A disputed payment stops counting as paid while the bank decides (its rows
 * go to CHARGEBACK) and counts again if we win. The team is alerted both
 * times: evidence has a deadline, and it's submitted in the Stripe Dashboard.
 */
async function handleDispute(dispute: Stripe.Dispute, phase: "opened" | "closed") {
  const paymentIntentId = intentIdOf(dispute.payment_intent);
  if (!paymentIntentId) return;
  const rows = await paymentService.getChargeRowsForIntent(paymentIntentId);
  if (rows.length === 0) {
    console.warn(`[Webhook] Dispute ${dispute.id} on intent ${paymentIntentId}, which pays for nothing we know`);
    return;
  }

  const wonOrDropped = phase === "closed" && DISPUTE_RESOLVED_FOR_US.has(dispute.status);
  if (phase === "opened") {
    await paymentService.setChargeStatusForIntent(paymentIntentId, ["SUCCEEDED"], "CHARGEBACK");
  } else if (wonOrDropped) {
    await paymentService.setChargeStatusForIntent(paymentIntentId, ["CHARGEBACK"], "SUCCEEDED");
  }

  const amount = formatCentsAsCurrency(dispute.amount, { currency: dispute.currency.toUpperCase() });
  const reason = dispute.reason.replace(/_/g, " ");
  const message =
    phase === "opened"
      ? `Payment disputed by the customer's bank (${amount}, ${reason})`
      : `Dispute closed: ${wonOrDropped ? "resolved in our favour" : "lost — the money was returned to the customer"}`;
  const bookingIds = [...new Set(rows.filter((r) => r.payableType === "BOOKING").map((r) => r.payableId))];
  for (const bookingId of bookingIds) {
    await bookingEventsService.logEvent({
      bookingId,
      eventType: phase === "opened" ? BOOKING_EVENT_TYPES.DISPUTE_OPENED : BOOKING_EVENT_TYPES.DISPUTE_CLOSED,
      actorType: "system",
      channel: "stripe",
      displayMessage: message,
      metadata: {
        disputeId: dispute.id,
        status: dispute.status,
        amountCents: dispute.amount,
        reason: dispute.reason,
        evidenceDueBy: dispute.evidence_details?.due_by ? new Date(dispute.evidence_details.due_by * 1000).toISOString() : null,
      },
    });
  }

  const booking = bookingIds[0] ? await bookingService.getBookingById(bookingIds[0]) : null;
  const dueBy = dispute.evidence_details?.due_by;
  await alertTeam({
    subject:
      phase === "opened"
        ? `⚠ Payment disputed — ${booking?.customerName ?? amount}`
        : `Dispute ${wonOrDropped ? "won" : "lost"} — ${booking?.customerName ?? amount}`,
    heading: phase === "opened" ? "A customer disputed a card payment" : "A payment dispute was closed",
    booking,
    extraLines: [
      { label: "Amount", value: amount },
      { label: "Reason", value: reason },
      { label: "Status", value: dispute.status.replace(/_/g, " ") },
      {
        label: "Evidence due",
        value: phase === "opened" && dueBy ? new Date(dueBy * 1000).toLocaleString("en-US", { timeZone: "America/New_York" }) : null,
      },
    ],
    note:
      phase === "opened"
        ? "Respond in the Stripe Dashboard (Payments → Disputes) before the evidence deadline, or the bank decides without us."
        : undefined,
  });
}

// ============================================================================
// VERIFY (the payment-success page)
// ============================================================================

export type CheckoutVerification =
  | { processing: true; message: string; bankDebit?: boolean }
  | {
      processing: false;
      bookingId: string;
      booking: {
        id: string;
        bookingType: string;
        customerName: string;
        startDateTime: Date | null;
        endDateTime: Date | null;
        numberOfPassengers: number | null;
        boatName: string | null;
        boatCategory: string | null;
        boatMainImage: string | null;
        boatTimezone: string | null;
        /** What the guest owes in all (the whole party, card fee waived or not). */
        totalAmountCents: number | null;
        /** One boat's breakdown; null for a party, which shows its total only. */
        basePriceCents: number | null;
        cleaningFeeCents: number | null;
        serviceFeeCents: number | null;
        captainFeeCents: number | null;
        addOnsCents: number | null;
        depositAmountCents: number | null;
        paidNowCents: number;
        totalPaidCents: number;
        remainingCents: number;
      } | null;
    };

/**
 * The payment-success page: records the checkout if the webhook hasn't yet
 * (the same fulfillCheckoutSession, so the two can't disagree), then reports
 * what was paid. Reloading it later changes nothing.
 */
export async function verifyCheckoutSession(sessionId: string): Promise<CheckoutVerification> {
  const session = await getStripe().checkout.sessions.retrieve(sessionId);

  if (session.status !== "complete") {
    throw new UserFacingError("Payment not completed");
  }
  // A bank debit completes checkout days before the money arrives; the
  // webhook books it then (checkout.session.async_payment_succeeded).
  if (session.payment_status === "unpaid") {
    return {
      processing: true,
      bankDebit: true,
      message: "Your bank payment is processing. We'll email you as soon as it clears.",
    };
  }

  const leadId = await fulfillCheckoutSession(session);
  if (!leadId) return { processing: true, message: "Payment successful — booking is still processing." };
  return describeCheckout(leadId, sessionId);
}

/** What the success page shows: the trip, and the party's money (paid today, in all, still to pay). */
async function describeCheckout(leadId: string, sessionId: string): Promise<CheckoutVerification> {
  const [details] = await db
    .select({
      id: bookings.id,
      bookingType: bookings.bookingType,
      customerName: bookings.customerName,
      startDateTime: bookings.startDateTime,
      endDateTime: bookings.endDateTime,
      numberOfPassengers: bookings.numberOfPassengers,
      addOns: bookings.addOns,
      boatName: boats.name,
      boatCategory: boats.category,
      boatMainImage: boats.mainImage,
      boatTimezone: boats.timezone,
      basePriceCents: bookingPricing.basePriceCents,
      cleaningFeeCents: bookingPricing.cleaningFeeCents,
      serviceFeeCents: bookingPricing.serviceFeeCents,
      serviceFeeWaived: bookingPricing.serviceFeeWaived,
      captainFeeCents: bookingPricing.captainFeeCents,
      depositAmountCents: bookingPricing.depositAmountCents,
    })
    .from(bookings)
    .leftJoin(boats, eq(bookings.boatId, boats.id))
    .leftJoin(bookingPricing, eq(bookings.id, bookingPricing.bookingId))
    .where(eq(bookings.id, leadId))
    .limit(1);

  if (!details) return { processing: true, message: "Booking is still processing." };

  const money = await bookingService.getPartyMoney(leadId, sessionId);
  const party = money.boats > 1;
  const cents = (value: number | null) => (!party && value ? Number(value) : null);
  const addOnsDollars = ((details.addOns as BookingAddOn[] | null) ?? []).reduce(
    (sum, a) => sum + (Number(a.total) || 0),
    0
  );

  return {
    processing: false,
    bookingId: leadId,
    booking: {
      id: details.id,
      bookingType: details.bookingType,
      customerName: details.customerName,
      startDateTime: details.startDateTime,
      endDateTime: details.endDateTime,
      numberOfPassengers: details.numberOfPassengers,
      boatName: party && details.boatName ? `${details.boatName} + ${money.boats - 1} more` : details.boatName,
      boatCategory: details.boatCategory,
      boatMainImage: details.boatMainImage,
      boatTimezone: details.boatTimezone,
      totalAmountCents: money.totalCents || null,
      basePriceCents: cents(details.basePriceCents),
      cleaningFeeCents: cents(details.cleaningFeeCents),
      serviceFeeCents: details.serviceFeeWaived ? null : cents(details.serviceFeeCents),
      captainFeeCents: cents(details.captainFeeCents),
      addOnsCents: party ? null : Math.round(addOnsDollars * 100) || null,
      depositAmountCents: cents(details.depositAmountCents),
      paidNowCents: money.paidNowCents,
      totalPaidCents: money.paidCents,
      remainingCents: Math.max(0, money.totalCents - money.paidCents),
    },
  };
}
