import "server-only";

import type Stripe from "stripe";

import { bookingService } from "@/features/bookings/services/booking.service";
import { bookingEventsService } from "@/features/bookings/services/booking-events.service";
import {
  availabilityService,
  isOverlapConstraintError,
} from "@/features/availability/services/availability.service";
import { paymentService } from "@/features/payments/payment.service";
import { confirmPaidBooking } from "@/features/bookings/services/confirm-paid-booking.service";
import { sendPaymentReceivedEmail } from "@/shared/lib/services/email.service";
import { alertTeam } from "@/features/bookings/lib/team-alerts";
import { pgErrorCode } from "@/shared/lib/errors";
import { dollarsToCents, formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { serviceFeeFromSnapshot } from "@/shared/lib/utils/pricing-utils";
import type { BookingAddOn } from "@/features/bookings/booking.types";

type InstantCheckoutFulfillmentResult =
  | { status: "created"; bookingId: string }
  | { status: "already_processed"; bookingId: string }
  | { status: "skipped"; reason: string };


/**
 * The price the guest paid, from the checkout session's metadata. Sessions
 * carry exact cents and the fee snapshot; sessions created before that carry
 * dollar strings, which are still read so in-flight checkouts settle.
 */
function pricingFromMetadata(metadata: Record<string, string>) {
  const cents = (key: string, legacyDollarsKey: string) =>
    metadata[key] != null
      ? parseInt(metadata[key], 10) || 0
      : dollarsToCents(parseFloat(metadata[legacyDollarsKey] || "0"));
  const serviceFeeCents = cents("serviceFeeCents", "serviceFee");
  const totalPriceCents = cents("totalAmountCents", "totalAmount");
  return {
    basePriceCents: cents("basePriceCents", "basePrice"),
    cleaningFeeCents: cents("cleaningFeeCents", "cleaningFee"),
    captainFeeCents: cents("captainFeeCents", "captainFee"),
    serviceFeeCents,
    totalPriceCents,
    depositAmountCents: cents("depositAmountCents", "depositAmount"),
    serviceFee: serviceFeeFromSnapshot({
      serviceFeeBps: metadata.serviceFeeBps != null ? parseInt(metadata.serviceFeeBps, 10) : null,
      serviceFeeFixedCents: parseInt(metadata.serviceFeeFixedCents || "0", 10),
      serviceFeeCents,
      totalAmountCents: totalPriceCents,
    }),
  };
}

/**
 * The webhook and the success page fulfilled the same checkout at the same
 * moment: the booking's unique checkout session id rejected the second one.
 */
function isDuplicateCheckout(error: unknown): boolean {
  return pgErrorCode(error) === "23505";
}

async function alreadyFulfilled(sessionId: string): Promise<InstantCheckoutFulfillmentResult> {
  const payment = await paymentService.getPaymentByStripeCheckoutSessionId(sessionId);
  if (!payment) throw new Error(`Checkout ${sessionId} was fulfilled elsewhere but has no payment row`);
  return { status: "already_processed", bookingId: payment.payableId };
}

/**
 * Create (or idempotently confirm) an instant-booking from a paid Stripe Checkout
 * session. Shared by the webhook handler and the success-page verify fallback.
 */
export async function fulfillInstantCheckoutSession(
  session: Stripe.Checkout.Session,
  existingPayment: Awaited<
    ReturnType<typeof paymentService.getPaymentByStripeCheckoutSessionId>
  >,
  options?: { sendConfirmationEmail?: boolean }
): Promise<InstantCheckoutFulfillmentResult> {
  const metadata = session.metadata || {};

  if (metadata.bookingType !== "INSTANT_BOOK") {
    return { status: "skipped", reason: "Not an instant booking session" };
  }

  if (!metadata.boatId || !metadata.userId || !metadata.startDateTime) {
    return { status: "skipped", reason: "Missing instant booking metadata" };
  }

  // Only money that has arrived books a boat (Instant Book takes cards,
  // which are paid by the time checkout completes).
  if (session.payment_status === "unpaid") {
    return { status: "skipped", reason: "Checkout complete but not paid yet" };
  }

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  if (existingPayment) {
    // A held overlap booking stays held; a cancelled one is never revived.
    await confirmPaidBooking(existingPayment.payableId, "Payment received (instant book)");
    if (existingPayment.status !== "SUCCEEDED" && paymentIntentId) {
      await paymentService.markPaymentSucceeded(existingPayment.id, paymentIntentId);
    }
    return { status: "already_processed", bookingId: existingPayment.payableId };
  }

  const startDateTime = new Date(metadata.startDateTime);
  const endDateTime = metadata.endDateTime ? new Date(metadata.endDateTime) : null;

  // If the slot was taken while the customer sat in Stripe checkout, their
  // money is already captured — so the booking is created as a PROPOSED
  // "overlap hold" (doesn't block the calendar, can't violate the DB
  // constraint) and flagged loudly for manual resolution: refund, move, or
  // rebook. It is NEVER silently stacked on top of another charter.
  let holdReason: string | null = null;
  if (endDateTime) {
    const availability = await availabilityService.checkTimeSlotAvailability(
      metadata.boatId,
      startDateTime,
      endDateTime
    );
    if (!availability.isAvailable) {
      holdReason =
        availability.conflicts.map((c) => c.reason).join("; ") || "slot conflict";
    }
  }

  let addOnSnapshot: BookingAddOn[] | undefined;
  if (metadata.addOns) {
    try {
      addOnSnapshot = JSON.parse(metadata.addOns);
    } catch {
      addOnSnapshot = undefined;
    }
  }

  const instantInput = {
    boatId: metadata.boatId,
    pricingTierId: metadata.pricingTierId || null,
    userId: metadata.userId,
    customerName: metadata.customerName || "",
    customerEmail: metadata.customerEmail || "",
    customerPhone: metadata.customerPhone || "",
    startDateTime,
    endDateTime,
    numberOfPassengers: parseInt(metadata.numberOfPassengers || "1", 10),
    needsCaptain: metadata.needsCaptain === "true",
    stripePaymentIntentId: paymentIntentId ?? undefined,
    stripeCheckoutSessionId: session.id,
    stripeCustomerId: (session.customer as string) || undefined,
    addOns: addOnSnapshot,
    pricingOverrideCents: pricingFromMetadata(metadata),
  };

  let newBooking;
  try {
    newBooking = await bookingService.createInstantBooking({
      ...instantInput,
      ...(holdReason ? { holdForReview: { reason: holdReason } } : {}),
    });
  } catch (error) {
    if (isDuplicateCheckout(error)) return alreadyFulfilled(session.id);
    if (!isOverlapConstraintError(error)) throw error;
    // Race loser: another booking landed between our check and this insert.
    // The DB constraint did its job — hold the paid booking instead.
    holdReason = holdReason ?? "Lost a booking race — slot was taken at payment time";
    try {
      newBooking = await bookingService.createInstantBooking({
        ...instantInput,
        holdForReview: { reason: holdReason },
      });
    } catch (retryError) {
      if (isDuplicateCheckout(retryError)) return alreadyFulfilled(session.id);
      throw retryError;
    }
  }

  if (holdReason) {
    await bookingEventsService.logEvent({
      bookingId: newBooking.id,
      eventType: "booking.overlap_hold",
      actorType: "system",
      channel: "webhook",
      displayMessage:
        "⚠ Paid instant booking landed on a taken slot — held for manual resolution",
      metadata: { reason: holdReason },
    });
  }

  // A held booking is NOT booked — the customer must not get a
  // confirmation email until an admin resolves the conflict.
  if (!holdReason && options?.sendConfirmationEmail !== false) {
    const fullBooking = await bookingService.getBookingById(newBooking.id);
    if (fullBooking) {
      await sendPaymentReceivedEmail(fullBooking).catch((e) =>
        console.warn("[InstantCheckout] Payment received email failed:", e)
      );
    }
  }

  // Team alert: an instant booking sells a slot with nobody on the desk
  // involved, and a conflict hold needs a human right now. Fires once — the
  // other of webhook/verify sees "already_processed".
  const created = await bookingService.getBookingById(newBooking.id);
  if (created) {
    await alertTeam({
      subject: holdReason
        ? `Instant booking needs attention — ${created.customerName}`
        : `Instant booking — ${created.customerName}${created.boatName ? ` · ${created.boatName}` : ""}`,
      heading: holdReason ? "Instant booking landed on a conflicting slot" : "New instant booking (paid)",
      booking: created,
      extraLines: [
        {
          label: "Paid",
          value:
            session.amount_total != null
              ? formatCentsAsCurrency(session.amount_total, {
                  currency: (session.currency ?? "usd").toUpperCase(),
                })
              : null,
        },
      ],
      note: holdReason
        ? `Slot conflict: ${holdReason}. The money is captured — refund, move, or rebook.`
        : "The guest was told their payment was received and that the team will confirm. Click Confirm booking on the booking page to send their confirmation.",
    });
  }

  return { status: "created", bookingId: newBooking.id };
}
