import { db } from "@/database/client";
import { alertTeam } from "@/features/messaging/alerts";
import { offerViolation, spentCodeWords } from "@/features/offers/domain/offer-rules";
import { getPayment, getPaymentTripContext } from "@/features/payments/queries/payments.reads";
import { createCheckoutSession, expireSessions } from "@/features/payments/stripe/checkout";
import { newPriceWords } from "@/features/trips/domain/pricing";
import type { TermsAgreed } from "@/features/trips/trip.types";
import { takeOffSpentCode } from "@/features/trips/use-cases/change-trip-code";
import { localDate, teamToday } from "@/shared/domain/local-time";
import type { CheckoutOption } from "@/shared/domain/values";
import { systemActor, type GuestActor } from "@/shared/lib/auth/actor";
import { ConflictError, RuleError, SlotTakenError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { attachCheckoutSession } from "./attach-checkout-session";
import { closeSameCodeCheckoutsFlow, TRIP_CHANGED } from "./close-same-code-checkouts.flow";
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
 *
 * No money is taken at a discount the guest can't have any more: their code is
 * asked again first, and once more if opening failed, since another checkout of
 * theirs may have turned out to be paid.
 */
export async function startCheckoutFlow(
  i: { tripId: string; option: CheckoutOption; terms: TermsAgreed | null; shownCents?: number },
  actor: GuestActor
): Promise<{ url: string }> {
  await refuseSpentCode(i.tripId, actor);
  await ensureStripeCustomerFlow({ tripId: i.tripId });
  let prep: PreparedCheckout;
  try {
    prep = await runUseCase(prepareCheckout, i, actor);
  } catch (error) {
    if (error instanceof SlotTakenError) await alertSlotTakenAtCheckout(i.tripId);
    throw error;
  }
  await expireSessions(prep.expireSessionIds);
  try {
    return { url: await openSession(prep, actor) };
  } catch (error) {
    // Only its refusal is said instead. An Instant Book trip may be gone by now (openSession), and
    // then why the checkout didn't open is what the guest and the server log need.
    await refuseSpentCode(i.tripId, actor).catch((refusal: unknown) => {
      if (refusal instanceof RuleError) throw refusal;
      console.error(`[Checkout] Couldn't ask trip ${i.tripId}'s code again:`, refusal);
    });
    throw error;
  }
}

/**
 * takeOffSpentCode, then the refusal once it's saved: the guest sees why, the new total, and that
 * nothing was charged, and presses again to pay it.
 */
async function refuseSpentCode(tripId: string, actor: GuestActor): Promise<void> {
  const off = await runUseCase(takeOffSpentCode, { tripId }, actor);
  if (off === null) return;
  const { spent, totalCents } = off;
  const message = `${spentCodeWords(spent)} ${newPriceWords(totalCents, "charged")}`;
  throw new RuleError([offerViolation({ reason: spent.reason, message })]);
}

/**
 * Stripe and tx2 for a prepared PENDING payment, shared with Instant Book: its
 * own open page when it has one (reuseUrl), else a new session. Either way the
 * guest's other checkouts with the trip's code are closed first.
 * The URL is handed out only while the payment is still PENDING: a price
 * change, dates taken, or a newer checkout with the same code cancelled it.
 */
export async function openSession(prep: PreparedCheckout, actor: GuestActor): Promise<string> {
  try {
    await closeSameCodeCheckoutsFlow(prep);
    return prep.reuseUrl ?? (await openNewSession(prep, actor));
  } catch (error) {
    if (prep.reuseUrl) throw error; // its page is open already: a retry finds it
    // As the system, not the guest: only the checkout clean-up may delete a
    // hidden Instant Book trip (deleteAbandonedInstantBook).
    await runUseCase(
      expireCheckout,
      { paymentId: prep.paymentId },
      systemActor("checkout-cleanup")
    ).catch((e) =>
      console.error(`[Checkout] Couldn't cancel payment ${prep.paymentId} after it didn't open:`, e)
    );
    throw error;
  }
}

async function openNewSession(prep: PreparedCheckout, actor: GuestActor): Promise<string> {
  const session = await createCheckoutSession(prep);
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
  await alertSlowMethods(session.slowMethods);
  const payment = await getPayment(db, prep.paymentId);
  if (payment?.state !== "PENDING") {
    // A retry gets the reason: the new price, or "These dates were just taken".
    throw new ConflictError(TRIP_CHANGED);
  }
  return session.url;
}

/**
 * Rule 8.3: which methods the pay page offers is a Stripe setting, and nobody is told when one that
 * takes days to clear is switched back on (KOS-1054). The team hears it once a day. The checkout
 * goes on either way: this never throws.
 */
async function alertSlowMethods(methods: readonly string[]): Promise<void> {
  try {
    if (methods.length === 0) return;
    await alertTeam({
      kind: "checkout_slow_method",
      subject: "The pay page offered a slow payment method",
      heading: "The pay page offered a slow payment method",
      lines: [],
      note: `A guest's pay page offered a payment method that takes days to clear (${methods.join(", ")}). These methods are meant to be off. Switch them off in Stripe under Settings, Payments, Payment methods, in the configuration the site uses.`,
      dedupeKey: `team:checkout_slow_method:${teamToday(new Date())}`,
    });
  } catch (error) {
    console.error("[Checkout] Couldn't tell the team about a slow payment method:", error);
  }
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
