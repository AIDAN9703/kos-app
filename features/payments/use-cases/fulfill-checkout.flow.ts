import type Stripe from "stripe";
import { db } from "@/database/client";
import { alertTeam } from "@/features/messaging/alerts";
import { getPayment, getPaymentBySession } from "@/features/payments/queries/payments.reads";
import { retrieveSessionForFulfill } from "@/features/payments/stripe/checkout";
import { stripeFacts } from "@/features/payments/stripe/facts";
import { cronActor, STRIPE_ACTOR, type Actor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import type { FulfillOutcome, FulfillSource, PaymentRow } from "../payment.types";
import { attachCheckoutSession } from "./attach-checkout-session";
import { expireCheckout } from "./expire-checkout";
import { recordCheckoutPayment } from "./record-checkout-payment";

/** Who the event rows name: Stripe told us, or the sweeper asked. */
function actorFor(source: FulfillSource): Actor {
  return source === "sweeper" ? cronActor("expire-checkouts") : STRIPE_ACTOR;
}

/** By the stored session id, else by the payment id we put in the session's metadata. */
async function findPayment(session: Stripe.Checkout.Session): Promise<PaymentRow | null> {
  const bySession = await getPaymentBySession(db, session.id);
  if (bySession) return bySession;
  const paymentId = session.metadata?.payment_id;
  if (!paymentId) return null;
  const byMetadata = await getPayment(db, paymentId);
  // Another session already on that payment means the metadata isn't ours to trust.
  return byMetadata && byMetadata.stripeCheckoutSessionId === null ? byMetadata : null;
}

/**
 * The one fulfill path (4.2): the webhook, the trip page's return, the legacy success page and the
 * sweeper. Safe to call as often and as concurrently as they like: the
 * session is re-read from Stripe every time, and recordCheckoutPayment
 * records it once, under the trip's lock.
 */
export async function fulfillCheckoutFlow(
  sessionOrId: Stripe.Checkout.Session | string,
  source: FulfillSource
): Promise<FulfillOutcome> {
  // 1. Outside any transaction: Stripe's truth, with the intent, charge and fee.
  const sessionId = typeof sessionOrId === "string" ? sessionOrId : sessionOrId.id;
  const session = await retrieveSessionForFulfill(sessionId);
  const actor = actorFor(source);

  // 2. Our payment row.
  const payment = await findPayment(session);
  if (!payment) {
    if (session.status === "complete") await alertUnknownSession(session);
    console.warn(`[Checkout] ${source}: session ${session.id} belongs to no payment we know`);
    return { kind: "unknown_session" };
  }

  // 3. Not paid (yet).
  if (session.status === "expired") {
    const { tripDeleted } = await runUseCase(expireCheckout, { paymentId: payment.id }, actor);
    return { kind: "expired", tripId: tripDeleted ? null : payment.tripId };
  }
  if (session.status === "open") return { kind: "open", tripId: payment.tripId };

  // Found by its metadata: the second transaction of its checkout never ran.
  if (payment.stripeCheckoutSessionId === null) {
    await runUseCase(
      attachCheckoutSession,
      {
        paymentId: payment.id,
        sessionId: session.id,
        url: session.url ?? "",
        expiresAt: new Date(session.expires_at * 1000),
      },
      actor
    );
  }

  // 4. Record it, once. The receipt and the rest go out after its commit.
  return runUseCase(
    recordCheckoutPayment,
    { paymentId: payment.id, facts: stripeFacts(session) },
    actor
  );
}

/** A paid session nobody here started: the team hears the amount and the email (4.2). */
async function alertUnknownSession(session: Stripe.Checkout.Session): Promise<void> {
  await alertTeam({
    kind: "unknown_session",
    subject: "A Stripe checkout we can't match to a trip",
    heading: "Someone paid a checkout that belongs to no trip",
    lines: [
      {
        label: "Amount",
        value: session.amount_total === null ? null : formatCents(session.amount_total),
      },
      { label: "Email", value: session.customer_details?.email ?? null },
      { label: "Name", value: session.customer_details?.name ?? null },
      { label: "Session", value: session.id },
      { label: "Trip ref", value: session.metadata?.trip_ref ?? null },
    ],
    note: "Find the trip in the Stripe Dashboard, then record the payment by hand or refund it.",
    dedupeKey: `team:unknown_session:${session.id}`,
  });
}
