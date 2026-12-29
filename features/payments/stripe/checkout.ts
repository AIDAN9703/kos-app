import type Stripe from "stripe";
import { getStripe } from "@/shared/lib/services/stripe.service";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import type { PreparedCheckout } from "../use-cases/prepare-checkout";

/** Everything fulfilling needs: the intent, its charge and the fee. */
const FULFILL_EXPAND = ["payment_intent.latest_charge.balance_transaction"];

/** Stripe refuses a session that expires sooner than 30 minutes after it is made. */
const MIN_SESSION_MS = 31 * 60_000;

/**
 * Methods that take days to clear (rule 8.3), under the names Stripe's settings show: the pay
 * page is meant to offer none of them.
 */
export const SLOW_PAYMENT_METHODS: Readonly<Record<string, string>> = {
  us_bank_account: "ACH Direct Debit",
  sepa_debit: "SEPA Direct Debit",
  acss_debit: "Canadian pre-authorized debit",
  au_becs_debit: "BECS Direct Debit",
  bacs_debit: "Bacs Direct Debit",
  sofort: "Sofort",
  customer_balance: "Bank transfer",
};

/** Retrieves the session with expand ["payment_intent.latest_charge.balance_transaction"]. */
export async function retrieveSessionForFulfill(
  sessionId: string
): Promise<Stripe.Checkout.Session> {
  return getStripe().checkout.sessions.retrieve(sessionId, { expand: FULFILL_EXPAND });
}

/**
 * Creates the Checkout Session for a prepared PENDING payment (4.1), idempotency key
 * checkout-<paymentId>. One line item for the amount the money module worked
 * out; the receipt itemizes. The guest comes back to their trip page.
 *
 * The session's expiry is the prepared one, pushed out just enough for
 * Stripe's 30-minute minimum, since the transaction that prepared it
 * committed a moment ago. The hold's 5-minute grace covers the difference.
 *
 * Which methods the page offers is Stripe's setting alone, so the slow ones it
 * offered (SLOW_PAYMENT_METHODS, by name) come back too, for the caller to raise.
 */
export async function createCheckoutSession(
  p: PreparedCheckout
): Promise<{ id: string; url: string; expiresAt: Date; slowMethods: string[] }> {
  const base = getBaseUrl();
  const metadata = { trip_id: p.tripId, payment_id: p.paymentId, trip_ref: p.tripRef };
  const expiresAtMs = Math.max(p.expiresAt.getTime(), Date.now() + MIN_SESSION_MS);
  const configuration = process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION;

  const session = await getStripe().checkout.sessions.create(
    {
      mode: "payment",
      customer: p.stripeCustomerId,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: p.amountCents,
            product_data: { name: p.label },
          },
        },
      ],
      client_reference_id: p.tripId,
      metadata,
      payment_intent_data: { metadata, description: p.description },
      expires_at: Math.ceil(expiresAtMs / 1000),
      success_url: `${base}/profile/trips/${p.tripId}?paid={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/profile/trips/${p.tripId}`,
      // Card and wallets only. Bank debit is off in this configuration (rule 8.3: it takes days
      // to clear), and so are Affirm and Klarna (Luke #13). Unset: the Dashboard default.
      ...(configuration ? { payment_method_configuration: configuration } : {}),
    },
    { idempotencyKey: `checkout-${p.paymentId}` }
  );
  if (!session.url) throw new Error(`Stripe returned checkout session ${session.id} without a URL`);
  return {
    id: session.id,
    url: session.url,
    expiresAt: new Date(session.expires_at * 1000),
    slowMethods: (session.payment_method_types ?? []).flatMap((type) =>
      Object.hasOwn(SLOW_PAYMENT_METHODS, type) ? [SLOW_PAYMENT_METHODS[type]] : []
    ),
  };
}

/** Expires these sessions, skipping ones that are complete or already expired. Never throws. */
export async function expireSessions(sessionIds: string[]): Promise<void> {
  for (const id of new Set(sessionIds)) {
    try {
      const stripe = getStripe();
      const session = await stripe.checkout.sessions.retrieve(id);
      if (session.status === "open") await stripe.checkout.sessions.expire(id);
    } catch (error) {
      console.warn(`[Checkout] Couldn't expire session ${id}:`, error);
    }
  }
}
