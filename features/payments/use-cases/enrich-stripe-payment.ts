import { getPayment } from "@/features/payments/queries/payments.reads";
import { lockPayment, setStripeEnrichment } from "@/features/payments/queries/payments.writes";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import type { PaymentMethod } from "@/shared/domain/values";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";

/**
 * The daily reconcile's backfill (4.10): a succeeded Stripe payment's charge,
 * fee and method type, and its method corrected from Stripe. These are
 * Stripe-owned facts, the one allowed edit of a succeeded payment; the amount
 * and state are never touched. Internal. Only gaps and real differences are
 * written. True when something changed.
 */
export const enrichStripePayment: UseCase<
  {
    paymentId: string;
    stripeChargeId: string | null;
    stripeFeeCents: number | null;
    stripeMethodType: string | null;
    method: PaymentMethod | null;
  },
  { changed: boolean }
> = async (ctx, input) => {
  const found = await getPayment(ctx.tx, input.paymentId);
  if (!found) throw new AccessDenied("That payment wasn't found.", 404);
  await lockTrip(ctx.tx, found.tripId);
  const payment = await lockPayment(ctx.tx, found.id);
  if (payment.state !== "SUCCEEDED" || !payment.stripePaymentIntentId) return { changed: false };

  const patch = {
    ...(input.stripeChargeId && input.stripeChargeId !== payment.stripeChargeId
      ? { stripeChargeId: input.stripeChargeId }
      : {}),
    ...(input.stripeFeeCents !== null && input.stripeFeeCents !== payment.stripeFeeCents
      ? { stripeFeeCents: input.stripeFeeCents }
      : {}),
    ...(input.stripeMethodType && input.stripeMethodType !== payment.stripeMethodType
      ? { stripeMethodType: input.stripeMethodType }
      : {}),
    ...(input.method && input.method !== payment.method ? { method: input.method } : {}),
  };
  if (Object.keys(patch).length === 0) return { changed: false };
  await setStripeEnrichment(ctx.tx, payment.id, patch);
  return { changed: true };
};
