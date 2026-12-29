import { holdTripDates } from "@/features/availability/use-cases/hold-trip-dates";
import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import { spentCodeNote } from "@/features/offers/domain/offer-rules";
import { getSpentCode } from "@/features/offers/queries/offers.reads";
import { splitGuestPaymentFlow } from "@/features/owner-payouts/use-cases/split-guest-payment.flow";
import { getPayment, getPaymentTripContext } from "@/features/payments/queries/payments.reads";
import {
  cancelOpenCheckouts,
  lockPayment,
  settleStripePayment,
} from "@/features/payments/queries/payments.writes";
import { lockTripBoats } from "@/features/trips/queries/trip-boats.writes";
import { lockTrip, updateTrip } from "@/features/trips/queries/trips.writes";
import { reserveIfPaid } from "@/features/trips/use-cases/reserve-if-paid";
import { moneyNow } from "@/features/trips/use-cases/trip-helpers";
import type { ReserveOutcome } from "@/features/trips/trip.types";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, SlotTakenError } from "@/shared/lib/errors";
import { trySavepoint, type UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import type { FulfillOutcome, StripeFacts } from "../payment.types";
import { markCheckoutFailed } from "./checkout-payment-failed";
import { expireCheckoutSessionsFlow } from "./expire-checkout-sessions.flow";
import { adminTripUrl } from "@/features/trips/domain/trip-links";
import { methodWords } from "./payment-helpers";
import { sendPaymentClearingFlow } from "./payment-messages.flow";
import { sendReceiptFlow } from "./send-receipt.flow";
import { syncRefundsFlow } from "./sync-refunds.flow";

const RESERVE_WORDS: Record<ReserveOutcome, string> = {
  reserved: "Reserved",
  confirmed: "Confirmed (every boat had its owner's OK and a captain)",
  unchanged: "Already reserved",
  slot_taken: "Not reserved: the dates were taken first",
  not_enough: "Not reserved yet: less than the amount needed",
  not_open: "Not reserved: the trip is closed",
};

const joinNotes = (...notes: (string | null)[]) => notes.filter(Boolean).join(" ") || undefined;

/**
 * 4.2 step 4: lock the trip, then the payment. Already SUCCEEDED → already.
 * Processing → PROCESSING and PAYMENT_CLEARING; paid → SUCCEEDED, then
 * reserveIfPaid with asOf = the payment row's createdAt (the day the checkout
 * was opened, lead decision 1). Real money is never refused: it is recorded on
 * a closed trip or a taken date too, and the problem is raised with an event
 * and a team alert. A bounced debit goes to markCheckoutFailed.
 *
 * The same for a trip whose code the guest had used up on another by then: it
 * is booked at the price they paid, and a note on it tells staff.
 *
 * And for money that takes an open trip past its total (a bank payment landing
 * after staff took the same money by hand, KOS-1054): the alert says to refund
 * the extra.
 *
 * Only the call that changes the payment queues the receipt, the alert, the
 * owner split and the refund catch-up, so a second fulfill sends nothing.
 */
export const recordCheckoutPayment: UseCase<
  { paymentId: string; facts: StripeFacts },
  FulfillOutcome
> = async (ctx, { paymentId, facts }) => {
  const found = await getPayment(ctx.tx, paymentId);
  if (!found) throw new AccessDenied("That payment wasn't found.", 404);
  // Lock order (section 2): the trip, its boats, then the payment.
  const trip = await lockTrip(ctx.tx, found.tripId);
  await lockTripBoats(ctx.tx, trip.id);
  const payment = await lockPayment(ctx.tx, paymentId);
  const ids = { tripId: trip.id, paymentId };
  if (payment.state === "SUCCEEDED") return { kind: "already", ...ids };

  if (facts.outcome === "failed") {
    const failed = await markCheckoutFailed(ctx, trip, payment);
    return failed ? { kind: "failed", ...ids } : { kind: "already", ...ids };
  }

  const context = await getPaymentTripContext(ctx.tx, trip.id);
  const tripRef = context?.tripRef ?? "A trip";
  const guestName = context?.customer.name ?? "a guest";
  // Asked while the trip has no money on it: from now on it keeps its code (offerChangeRefusal).
  const spent = await getSpentCode(ctx.tx, trip.id);
  const codeNote = spent && spentCodeNote(spent);
  const noteSpentCode = async () => {
    if (codeNote === null) return;
    await logEvent(ctx, {
      tripId: trip.id,
      type: EVENT_TYPES.NOTE_ADDED,
      summary: codeNote,
      content: "They paid before the code came off. This trip keeps the price they paid.",
      data: { paymentId, offer: spent },
    });
  };

  if (facts.outcome === "processing") {
    const { changed } = await settleStripePayment(ctx.tx, paymentId, facts);
    if (!changed) return { kind: "already", ...ids };
    await noteSpentCode();
    if (trip.hiddenUntilPaid) await updateTrip(ctx.tx, trip.id, { hiddenUntilPaid: false });

    // A Quoted trip keeps its dates while the debit clears (5.1), with no expiry.
    let slotTaken = false;
    if (trip.stage === "QUOTED") {
      const held = await trySavepoint(ctx, (sp) =>
        holdTripDates(sp, {
          tripId: trip.id,
          kind: "PAYMENT_CLEARING",
          expiresAt: null,
          imports: "skip",
        })
      );
      if (!held.ok) {
        if (!(held.error instanceof SlotTakenError)) throw held.error;
        slotTaken = true;
        await logEvent(ctx, {
          tripId: trip.id,
          type: EVENT_TYPES.SLOT_TAKEN,
          summary: "A bank payment is clearing, but the dates were taken first",
          data: { paymentId, via: "payment_clearing" },
        });
      }
    }
    await logEvent(ctx, {
      tripId: trip.id,
      customerId: context?.customer.id,
      type: EVENT_TYPES.PAYMENT_CLEARING,
      summary: `Bank payment of ${formatCents(payment.amountCents)} submitted; it clears in a few days`,
      before: { state: payment.state },
      after: {
        state: "PROCESSING",
        method: "BANK_DEBIT",
        amountCents: facts.amountCents || payment.amountCents,
      },
      data: { paymentId, paymentIntentId: facts.paymentIntentId },
    });
    ctx.after(() => sendPaymentClearingFlow({ paymentId }));
    ctx.after(() =>
      alertTeam({
        kind: "payment_clearing",
        subject: `Bank payment clearing: ${tripRef} · ${guestName}`,
        heading: slotTaken
          ? "A bank payment is clearing, but the dates were taken first"
          : "A bank payment was submitted and is clearing",
        lines: [
          { label: "Trip", value: tripRef },
          { label: "Guest", value: guestName },
        ],
        note: joinNotes(
          slotTaken
            ? "The money isn't in yet, and the boat's time is held by something else. Sort out the dates on the trip page."
            : "The trip's dates are held until the debit clears (usually 4 business days). Don't take this money another way while it clears.",
          codeNote
        ),
        figures: "trip",
        link: adminTripUrl(trip.id),
        tripId: trip.id,
        dedupeKey: `team:payment_clearing:${paymentId}`,
      })
    );
    return { kind: "recorded", ...ids, reserve: "clearing" };
  }

  const settled = { ...facts, receivedAt: facts.receivedAt ?? ctx.now };
  const { changed } = await settleStripePayment(ctx.tx, paymentId, settled);
  if (!changed) return { kind: "already", ...ids };
  await noteSpentCode();
  const amountCents = facts.amountCents > 0 ? facts.amountCents : payment.amountCents;
  if (trip.hiddenUntilPaid) await updateTrip(ctx.tx, trip.id, { hiddenUntilPaid: false });

  await logEvent(ctx, {
    tripId: trip.id,
    customerId: context?.customer.id,
    type: EVENT_TYPES.PAYMENT_RECEIVED,
    summary: `Payment received: ${formatCents(amountCents)} by ${methodWords(facts.method)}`,
    before: { state: payment.state, amountCents: payment.amountCents },
    after: { state: "SUCCEEDED", amountCents, method: facts.method },
    data: {
      paymentId,
      option: payment.checkoutOption,
      paymentIntentId: facts.paymentIntentId,
      chargeId: facts.chargeId,
      stripeFeeCents: facts.stripeFeeCents,
      stripeMethodType: facts.stripeMethodType,
    },
  });

  const closed = trip.stage === "LOST" || trip.stage === "CANCELLED";
  if (closed) {
    await logEvent(ctx, {
      tripId: trip.id,
      type: EVENT_TYPES.PAYMENT_ON_CLOSED_TRIP,
      summary: `${formatCents(amountCents)} was paid on a ${trip.stage === "LOST" ? "Lost" : "Cancelled"} trip`,
      data: { paymentId, stage: trip.stage },
    });
  }

  const reserve = await reserveIfPaid(ctx, {
    tripId: trip.id,
    via: "payment",
    asOf: payment.createdAt,
  });
  // The amount owed changed: no other open checkout may ask for the old one.
  const sessions = await cancelOpenCheckouts(ctx.tx, trip.id);
  if (sessions.length > 0) ctx.after(() => expireCheckoutSessionsFlow(sessions));
  // Paid past its total, as a bank payment landing after staff took the same money by hand
  // (KOS-1054). A closed trip's refund due is 0, so its own note stands.
  const { money } = await moneyNow(ctx, trip.id);
  const overpaidNote =
    money.refundDueCents > 0
      ? "This trip is now paid more than its total. Refund the extra from the trip page."
      : null;

  ctx.after(() => sendReceiptFlow({ paymentId }));
  ctx.after(() =>
    alertTeam({
      kind: closed ? "payment_on_closed_trip" : "payment_received",
      subject: closed
        ? `Payment on a closed trip: ${tripRef} · ${guestName}`
        : `Payment received: ${tripRef} · ${guestName}`,
      heading: closed
        ? "Money was paid on a trip that is closed"
        : `Payment received (${methodWords(facts.method)})`,
      lines: [
        { label: "Trip", value: tripRef },
        { label: "Guest", value: guestName },
        { label: "Booking", value: RESERVE_WORDS[reserve] },
      ],
      note: joinNotes(
        closed
          ? "The money is captured. Decide on the trip page whether to reopen the trip or refund it."
          : reserve === "slot_taken"
            ? "The money is captured, but the dates were taken first. Resolve it on the trip page and refund if needed."
            : null,
        overpaidNote,
        codeNote
      ),
      figures: "trip",
      link: adminTripUrl(trip.id),
      tripId: trip.id,
      dedupeKey: `team:payment_received:${paymentId}`,
    })
  );
  ctx.after(() => splitGuestPaymentFlow(paymentId));
  // Refund events that arrived before the payment was recorded found nothing to attach to.
  const intent = facts.paymentIntentId;
  if (intent) ctx.after(() => syncRefundsFlow(intent));

  return { kind: "recorded", ...ids, reserve };
};
