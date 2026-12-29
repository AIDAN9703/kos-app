import { db } from "@/database/client";
import { sendMessage } from "@/features/messaging/send";
import {
  getPayment,
  getPaymentTripContext,
  getRefund,
} from "@/features/payments/queries/payments.reads";
import { getTripEmailData } from "@/features/trips/queries/trip-views.reads";
import type { TripEmailData } from "@/features/trips/trip-email.types";
import type { TripStage } from "@/shared/domain/values";

/**
 * The guest's payment emails other than the receipt: clearing, failed and
 * refund issued. Called from ctx.after or a flow; each never throws and is
 * sent once (its dedupe key, section 7).
 */

/** The trip's email data, its stage, and who to send it to, or null when the guest has no email. */
export async function guestTripEmail(
  tripId: string
): Promise<{ trip: TripEmailData; stage: TripStage; customerId: string; email: string } | null> {
  const context = await getPaymentTripContext(db, tripId);
  if (!context) return null;
  const trip = await getTripEmailData(db, tripId);
  const email = trip.customerEmail ?? context.customer.email;
  if (!email) {
    console.warn(`[Payments] ${context.tripRef} has no guest email; nothing sent.`);
    return null;
  }
  return { trip, stage: context.stage, customerId: context.customer.id, email };
}

/** guest.payment_clearing: the bank debit was submitted and takes a few days. */
export async function sendPaymentClearingFlow(i: { paymentId: string }): Promise<void> {
  try {
    const payment = await getPayment(db, i.paymentId);
    if (!payment) return;
    const guest = await guestTripEmail(payment.tripId);
    if (!guest) return;
    await sendMessage({
      dedupeKey: `payment_clearing:${payment.id}`,
      channel: "EMAIL",
      template: "guest.payment_clearing",
      data: { trip: guest.trip, amountCents: payment.amountCents },
      to: { address: guest.email, name: guest.trip.customerName },
      audience: "guest",
      links: { customerId: guest.customerId, tripId: payment.tripId },
    });
  } catch (error) {
    console.error(`[Payments] Clearing email for ${i.paymentId} failed:`, error);
  }
}

/** guest.payment_failed: "pay again from your trip page", or nothing to do when nothing is left to pay. */
export async function sendPaymentFailedFlow(i: { paymentId: string }): Promise<void> {
  try {
    const payment = await getPayment(db, i.paymentId);
    if (!payment) return;
    const guest = await guestTripEmail(payment.tripId);
    if (!guest) return;
    await sendMessage({
      dedupeKey: `payment_failed:${payment.id}`,
      channel: "EMAIL",
      template: "guest.payment_failed",
      data: { trip: guest.trip, amountCents: payment.amountCents },
      to: { address: guest.email, name: guest.trip.customerName },
      audience: "guest",
      links: { customerId: guest.customerId, tripId: payment.tripId },
    });
  } catch (error) {
    console.error(`[Payments] Failed-payment email for ${i.paymentId} failed:`, error);
  }
}

/** guest.refund_issued, once the refund is on its way (a manual one at once, Stripe's once accepted). */
export async function sendRefundIssuedFlow(i: { refundId: string }): Promise<void> {
  try {
    const refund = await getRefund(db, i.refundId);
    if (!refund || refund.kind !== "REFUND") return;
    if (refund.status === "FAILED" || refund.status === "CANCELLED") return;
    const payment = await getPayment(db, refund.paymentId);
    if (!payment) return;
    const guest = await guestTripEmail(payment.tripId);
    if (!guest) return;
    await sendMessage({
      dedupeKey: `refund_issued:${refund.id}`,
      channel: "EMAIL",
      template: "guest.refund_issued",
      data: { trip: guest.trip, amountCents: refund.amountCents, method: payment.method },
      to: { address: guest.email, name: guest.trip.customerName },
      audience: "guest",
      links: { customerId: guest.customerId, tripId: payment.tripId },
    });
  } catch (error) {
    console.error(`[Payments] Refund email for ${i.refundId} failed:`, error);
  }
}
