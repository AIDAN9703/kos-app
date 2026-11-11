import { db } from "@/database/client";
import { alertTeam } from "@/features/messaging/alerts";
import { getPayment, getPaymentTripContext } from "@/features/payments/queries/payments.reads";
import { createCheckoutSession, expireSessions } from "@/features/payments/stripe/checkout";
import type { TermsAgreed } from "@/features/trips/trip.types";
import { localDate } from "@/shared/domain/local-time";
import type { CheckoutOption } from "@/shared/domain/values";
import { systemActor, type GuestActor } from "@/shared/lib/auth/actor";
import { ConflictError, SlotTakenError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { attachCheckoutSession } from "./attach-checkout-session";
import { ensureStripeCustomerFlow } from "./ensure-stripe-customer.flow";
import { expireCheckout } from "./expire-checkout";
import { adminTripUrl } from "@/features/trips/domain/trip-links";
import { prepareCheckout, type PreparedCheckout } from "./prepare-checkout";

/**
 * prepareCheckout, Stripe, then attachCheckoutSession (4.1). Returns the page to send the guest to.
 *
 * The Stripe pattern (section 2): our PENDING row commits first, Stripe is
 * called with an idempotency key from its id, and the session is recorded in
 * a second transaction. If Stripe fails, the row is cancelled and the hold
 * reverted at once rather than left for the sweeper.
 */
export async function startCheckoutFlow(
  i: { tripId: string; option: CheckoutOption; terms: TermsAgreed | null },
  actor: GuestActor
): Promise<{ url: string }> {
  await ensureStripeCustomerFlow({ tripId: i.tripId });
  let prep: PreparedCheckout;
  try {
    prep = await runUseCase(prepareCheckout, i, actor);
  } catch (error) {
    if (error instanceof SlotTakenError) await alertSlotTakenAtCheckout(i.tripId);
    throw error;
  }
  if (prep.reuseUrl) {
    await expireSessions(prep.expireSessionIds);
    return { url: prep.reuseUrl };
  }
  const url = await openSession(prep, actor);
  await expireSessions(prep.expireSessionIds);
  return { url };
}

/**
 * Stripe and tx2 for a prepared PENDING payment, shared with Instant Book.
 * The URL is handed out only while the payment is still PENDING: a price
 * change, or dates taken, between the two transactions cancelled it.
 */
export async function openSession(prep: PreparedCheckout, actor: GuestActor): Promise<string> {
  let session: Awaited<ReturnType<typeof createCheckoutSession>>;
  try {
    session = await createCheckoutSession(prep);
  } catch (error) {
    // As the system, not the guest: only the checkout clean-up may delete a
    // hidden Instant Book trip (deleteAbandonedInstantBook).
    await runUseCase(
      expireCheckout,
      { paymentId: prep.paymentId },
      systemActor("checkout-cleanup")
    ).catch((e) =>
      console.error(`[Checkout] Couldn't cancel payment ${prep.paymentId} after Stripe failed:`, e)
    );
    throw error;
  }
  await runUseCase(
    attachCheckoutSession,
    {
      paymentId: prep.paymentId,
      sessionId: session.id,
      url: session.url,
      expiresAt: session.expiresAt,
    },
    actor
  );
  const payment = await getPayment(db, prep.paymentId);
  if (payment?.state !== "PENDING") {
    // A retry gets the reason: the new price, or "These dates were just taken".
    throw new ConflictError("Your trip changed while checkout was opening. Please try again.");
  }
  return session.url;
}

/** 4.1 step 2: the guest was told "These dates were just taken"; staff hear it once a day per trip. */
async function alertSlotTakenAtCheckout(tripId: string): Promise<void> {
  const context = await getPaymentTripContext(db, tripId).catch(() => null);
  const day = context ? localDate(new Date(), context.timezone) : "";
  await alertTeam({
    kind: "checkout_slot_taken",
    subject: `Dates taken at checkout: ${context?.tripRef ?? "a trip"} · ${context?.customer.name ?? "a guest"}`,
    heading: "A guest tried to pay, but the dates were taken first",
    lines: [
      { label: "Trip", value: context?.tripRef ?? null },
      { label: "Guest", value: context?.customer.name ?? null },
    ],
    note: "The quote's hold had lapsed and another booking or block took the time. Offer other dates or another boat.",
    link: adminTripUrl(tripId),
    tripId,
    dedupeKey: `team:checkout_slot_taken:${tripId}:${day}`,
  });
}
