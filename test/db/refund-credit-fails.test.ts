import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { refunds, tripLines } from "@/database/schema";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { handleStripeEventFlow } from "@/features/payments/use-cases/handle-stripe-event.flow";
import { refundPaymentFlow } from "@/features/payments/use-cases/refund-payment.flow";
import { loadOneTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { ConflictError } from "@/shared/lib/errors";
import { paidCents, tripTotalCents } from "@/shared/money";
import {
  eventsOf,
  makeBoat,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  openCheckout,
  outside,
  payCheckoutSession,
  stripeEvent,
  TOTAL_CENTS,
  unique,
} from "./setup";

async function money(tripId: string) {
  const facts = await loadOneTripMoneyFacts(db, tripId);
  if (!facts) throw new Error(`No money facts for ${tripId}`);
  return { totalCents: tripTotalCents(facts.lines), paidCents: paidCents(facts) };
}

async function creditLines(tripId: string) {
  return (await db.select().from(tripLines).where(eq(tripLines.tripId, tripId))).filter(
    (l) => l.kind === "REFUND_CREDIT"
  );
}

/** A quoted trip the guest paid in full by card, fulfilled. */
async function paidTrip() {
  const staff = await makeStaff(["admin", "superadmin"]);
  const guest = await makeGuest();
  const boat = await makeBoat();
  const trip = await makeQuotedTrip(staff.actor, boat.boatId);
  const { sessionId, paymentId } = await openCheckout(trip.tripId, guest.actor, "FULL");
  const { paymentIntentId } = payCheckoutSession(sessionId);
  expect(await fulfillCheckoutFlow(sessionId, "return")).toMatchObject({ kind: "recorded" });
  return { staff, trip, paymentId, paymentIntentId };
}

/**
 * ARCHITECTURE 4.6: a refund that lowers the price carries a REFUND_CREDIT
 * line. When the refund fails, whether Stripe refuses it at once or reports it
 * failed later, the refund is FAILED, its credit line goes (the price is back)
 * and the team is told.
 */
describe("a refund failing", () => {
  it("drops the credit line when Stripe refuses the refund", async () => {
    const { staff, trip, paymentId } = await paidTrip();
    expect(await money(trip.tripId)).toEqual({ totalCents: TOTAL_CENTS, paidCents: TOTAL_CENTS });

    outside.refundAnswers.push({ failure: "Charge ch_test has already been refunded." });
    await expect(
      refundPaymentFlow(
        {
          paymentId,
          amountCents: 20_000,
          reason: "GOODWILL",
          creditCents: 20_000,
          notifyGuest: true,
          idempotencyKey: unique("refund"),
        },
        staff.actor
      )
    ).rejects.toBeInstanceOf(ConflictError);

    const [refund] = await db.select().from(refunds).where(eq(refunds.paymentId, paymentId));
    expect(refund).toMatchObject({ status: "FAILED", amountCents: 20_000, stripeRefundId: null });
    expect(await creditLines(trip.tripId)).toEqual([]);
    expect(await money(trip.tripId)).toEqual({ totalCents: TOTAL_CENTS, paidCents: TOTAL_CENTS });

    // Logged both ways, the team is told, and the guest hears nothing about a refund that didn't happen.
    expect(await eventsOf(trip.tripId, EVENT_TYPES.REFUND_ISSUED)).toHaveLength(1);
    const failed = await eventsOf(trip.tripId, EVENT_TYPES.REFUND_FAILED);
    expect(failed).toHaveLength(1);
    expect(failed[0].after).toMatchObject({ status: "FAILED", creditCents: 0 });
    const alerts = await messagesKeyed(`team:refund_failed:${refund.id}:`);
    expect(alerts.map((m) => m.toAddress)).toEqual([staff.email]);
    expect(await messagesKeyed(`refund_issued:${refund.id}`)).toEqual([]);
  });

  it("drops the credit line when Stripe reports a pending refund failed", async () => {
    const { staff, trip, paymentId, paymentIntentId } = await paidTrip();

    // Stripe takes it, still pending: the price is lowered, paid isn't yet (pending refunds don't count).
    outside.refundAnswers.push({ status: "PENDING" });
    const { refundId } = await refundPaymentFlow(
      {
        paymentId,
        amountCents: 30_000,
        reason: "CANCELLATION",
        creditCents: 25_000,
        notifyGuest: false,
        idempotencyKey: unique("refund"),
      },
      staff.actor
    );
    const [pending] = await db.select().from(refunds).where(eq(refunds.id, refundId));
    expect(pending.status).toBe("PENDING");
    expect(pending.stripeRefundId).toMatch(/^re_test_/);
    expect((await creditLines(trip.tripId)).map((l) => l.amountCents)).toEqual([-25_000]);
    expect(await money(trip.tripId)).toEqual({
      totalCents: TOTAL_CENTS - 25_000,
      paidCents: TOTAL_CENTS,
    });

    // Then the bank bounces it: refund.failed, and the sync reads Stripe's list.
    const stripeRefund = outside.stripeRefunds.get(paymentIntentId)![0];
    stripeRefund.status = "failed";
    await handleStripeEventFlow(stripeEvent("refund.failed", stripeRefund));

    const [failed] = await db.select().from(refunds).where(eq(refunds.id, refundId));
    expect(failed.status).toBe("FAILED");
    expect(await creditLines(trip.tripId)).toEqual([]);
    expect(await money(trip.tripId)).toEqual({ totalCents: TOTAL_CENTS, paidCents: TOTAL_CENTS });
    expect(await eventsOf(trip.tripId, EVENT_TYPES.REFUND_FAILED)).toHaveLength(1);
    expect(await messagesKeyed(`team:refund_failed:${refundId}:`)).toHaveLength(1);

    // A second delivery of the same news changes nothing (statuses only move forward).
    await handleStripeEventFlow(stripeEvent("refund.updated", stripeRefund));
    expect(await eventsOf(trip.tripId, EVENT_TYPES.REFUND_FAILED)).toHaveLength(1);
    expect(await creditLines(trip.tripId)).toEqual([]);
  });

  it("drops the credit line and puts the money back when a succeeded refund fails", async () => {
    const { staff, trip, paymentId, paymentIntentId } = await paidTrip();

    // Stripe answers "succeeded" at once: the price and paid both come down.
    const { refundId } = await refundPaymentFlow(
      {
        paymentId,
        amountCents: 30_000,
        reason: "PRICE_CHANGE",
        creditCents: 30_000,
        notifyGuest: false,
        idempotencyKey: unique("refund"),
      },
      staff.actor
    );
    const [succeeded] = await db.select().from(refunds).where(eq(refunds.id, refundId));
    expect(succeeded.status).toBe("SUCCEEDED");
    expect(await money(trip.tripId)).toEqual({
      totalCents: TOTAL_CENTS - 30_000,
      paidCents: TOTAL_CENTS - 30_000,
    });

    // Days later the refund fails at the bank (Stripe moves succeeded → failed).
    const stripeRefund = outside.stripeRefunds.get(paymentIntentId)![0];
    stripeRefund.status = "failed";
    await handleStripeEventFlow(stripeEvent("refund.failed", stripeRefund));

    const [failed] = await db.select().from(refunds).where(eq(refunds.id, refundId));
    expect(failed.status).toBe("FAILED");
    expect(await creditLines(trip.tripId)).toEqual([]);
    expect(await money(trip.tripId)).toEqual({ totalCents: TOTAL_CENTS, paidCents: TOTAL_CENTS });
    expect(await eventsOf(trip.tripId, EVENT_TYPES.REFUND_FAILED)).toHaveLength(1);
  });
});
