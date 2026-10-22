import { db } from "@/database/client";
import { getPaymentTripContext } from "@/features/payments/queries/payments.reads";
import { createInstantBookTrip } from "@/features/trips/use-cases/create-instant-book-trip";
import type { GuestTripInput } from "@/features/trips/trip.types";
import { RULES } from "@/shared/domain/policy";
import type { CheckoutOption } from "@/shared/domain/values";
import { systemActor, type GuestActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { ensureStripeCustomerFlow } from "./ensure-stripe-customer.flow";
import { expireCheckout } from "./expire-checkout";
import { describeCheckout } from "./payment-helpers";
import { openSession } from "./start-checkout.flow";

/**
 * createInstantBookTrip, ensureStripeCustomerFlow, Stripe, then attachCheckoutSession (4.4).
 * The hidden trip, its CHECKOUT_HOLD and its PENDING payment commit together
 * (a taken slot leaves nothing behind); then the same Stripe steps as a
 * quote's checkout, and the same fulfill path when it's paid.
 */
export async function startInstantBookFlow(
  i: GuestTripInput & { option: CheckoutOption },
  actor: GuestActor
): Promise<{ url: string; tripId: string }> {
  const created = await runUseCase(createInstantBookTrip, i, actor);
  let stripeCustomerId: string;
  try {
    stripeCustomerId = await ensureStripeCustomerFlow({ tripId: created.tripId });
  } catch (error) {
    // Free the dates now rather than in 45 minutes: the guest can try again. As the
    // system, since only the checkout clean-up may delete the hidden trip.
    await runUseCase(
      expireCheckout,
      { paymentId: created.paymentId },
      systemActor("checkout-cleanup")
    ).catch((e) =>
      console.error(`[Instant Book] Couldn't clear trip ${created.tripId} after Stripe failed:`, e)
    );
    throw error;
  }
  const context = await getPaymentTripContext(db, created.tripId);
  if (!context) throw new Error(`startInstantBookFlow: trip ${created.tripId} is gone`);
  const { label, description } = describeCheckout(context, i.option);
  const url = await openSession(
    {
      paymentId: created.paymentId,
      tripId: created.tripId,
      tripRef: context.tripRef,
      option: i.option,
      amountCents: created.amountCents,
      label,
      description,
      stripeCustomerId,
      expiresAt: new Date(Date.now() + RULES.checkoutHoldMinutes * 60_000),
      reuseUrl: null,
      expireSessionIds: [],
    },
    actor
  );
  return { url, tripId: created.tripId };
}
