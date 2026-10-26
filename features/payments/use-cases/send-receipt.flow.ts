import { db } from "@/database/client";
import { sendMessage } from "@/features/messaging/send";
import { getPayment } from "@/features/payments/queries/payments.reads";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { getTripEmailData } from "@/features/trips/queries/trip-views.reads";
import { localDate } from "@/shared/domain/local-time";
import { receipt, type Receipt } from "@/shared/money";
import { guestTripEmail } from "./payment-messages.flow";

/**
 * The receipt for one SUCCEEDED payment (rule 8.6): paid today, paid in
 * total, what's left and when it's due, worked out by the money module on
 * the trip's region-local today. Its lines are the trip's own, labelled.
 * Null when the payment isn't SUCCEEDED.
 */
export async function loadPaymentReceipt(paymentId: string, now: Date): Promise<Receipt | null> {
  const payment = await getPayment(db, paymentId);
  if (!payment || payment.state !== "SUCCEEDED") return null;
  const facts = (await loadTripMoneyFacts(db, [payment.tripId])).get(payment.tripId);
  if (!facts) return null;
  const trip = await getTripEmailData(db, payment.tripId);
  const figures = receipt({
    facts,
    paymentId,
    today: localDate(now, trip.timezone),
    lineLabels: new Map(),
  });
  return { ...figures, lines: trip.lines };
}

/**
 * guest.payment_receipt for one payment (rule 8.6), sent once. Never throws.
 * It reads the trip after commit: a payment that confirmed the trip
 * (reserveIfPaid) sent guest.trip_confirmed first, so the receipt says so.
 */
export async function sendReceiptFlow(i: { paymentId: string }): Promise<void> {
  try {
    const payment = await getPayment(db, i.paymentId);
    if (!payment || payment.state !== "SUCCEEDED") return;
    const figures = await loadPaymentReceipt(payment.id, new Date());
    const guest = figures ? await guestTripEmail(payment.tripId) : null;
    if (!figures || !guest) return;
    await sendMessage({
      dedupeKey: `receipt:${payment.id}`,
      channel: "EMAIL",
      template: "guest.payment_receipt",
      data: { trip: guest.trip, receipt: figures, confirmed: guest.stage === "CONFIRMED" },
      to: { address: guest.email, name: guest.trip.customerName },
      audience: "guest",
      links: { customerId: guest.customerId, tripId: payment.tripId },
    });
  } catch (error) {
    console.error(`[Payments] Receipt for ${i.paymentId} failed:`, error);
  }
}
