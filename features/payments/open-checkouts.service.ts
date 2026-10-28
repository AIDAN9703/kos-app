import "server-only";

import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/database/db";
import { bookings, payments } from "@/database/schema";
import { paymentService } from "@/features/payments/payment.service";
import { getStripe } from "@/shared/lib/services/stripe.service";

/**
 * Close every Stripe Checkout still open for a booking's charter party, so a
 * guest with an old checkout tab can't pay for what just changed (a boat
 * cancelled, money recorded off-card). Their pending rows are voided; a
 * session Stripe already completed is left for the webhook to settle. The
 * guest's next "Pay" opens a fresh checkout at the right amount.
 */
export async function expireOpenCheckouts(bookingId: string): Promise<void> {
  const [row] = await db
    .select({ groupId: bookings.bookingGroupId })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!row) return;
  const partyIds = row.groupId
    ? (await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.bookingGroupId, row.groupId))).map(
        (b) => b.id
      )
    : [bookingId];

  const open = await db
    .selectDistinct({ sessionId: payments.stripeCheckoutSessionId })
    .from(payments)
    .where(
      and(
        eq(payments.payableType, "BOOKING"),
        inArray(payments.payableId, partyIds),
        eq(payments.status, "PENDING"),
        eq(payments.paymentMethodType, "STRIPE_CHECKOUT"),
        isNotNull(payments.stripeCheckoutSessionId)
      )
    );

  const stripe = getStripe();
  for (const { sessionId } of open) {
    if (!sessionId) continue;
    let status = (await stripe.checkout.sessions.retrieve(sessionId)).status;
    if (status === "open") status = (await stripe.checkout.sessions.expire(sessionId)).status;
    if (status === "expired") await paymentService.setStatusForSession(sessionId, ["PENDING"], "CANCELLED");
  }
}
