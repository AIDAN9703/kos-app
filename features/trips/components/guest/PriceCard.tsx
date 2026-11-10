import { PayTripPanel } from "@/features/payments/components/guest/PayTripPanel";
import { BillingPortalButton } from "@/features/profile/components/BillingPortalButton";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { STRIPE_PAYMENT_METHODS, type PaymentMethod } from "@/shared/domain/values";
import { TripPriceLines } from "./TripPriceLines";

const STRIPE_METHODS: readonly PaymentMethod[] = STRIPE_PAYMENT_METHODS;

/**
 * The trip page's one card (#pay): the price as a receipt (TripPriceLines:
 * every line, the total, each payment and refund, the balance), then Pay,
 * then where the receipts go and the saved cards.
 */
export function PriceCard({
  trip,
  viewer,
  className,
}: {
  trip: MyTripVM;
  viewer: { email: string; emailVerified: boolean };
  /** Layout only. */
  className?: string;
}) {
  const { money } = trip;
  const paid = trip.payments.length > 0 || trip.refunds.length > 0;
  // The card portal knows only Stripe payments (a bank debit still clearing is one).
  const paidAtStripe = trip.payments.some(
    (p) => p.state === "PROCESSING" || (p.method !== null && STRIPE_METHODS.includes(p.method))
  );

  return (
    <ProfileCard id="pay" variant="card" title="Price details" className={className}>
      <TripPriceLines trip={trip} />

      {trip.canPay ? (
        <div className="mt-6">
          <PayTripPanel
            tripId={trip.tripId}
            options={money.options}
            dueDate={money.dueDate}
            email={viewer.email}
            emailVerified={viewer.emailVerified}
            initialOption={trip.openCheckoutOption}
            finishing={trip.inCheckout}
            askTerms={trip.termsNeeded}
          />
        </div>
      ) : null}

      {paid || trip.canPay ? (
        <p className="mt-4 text-meta text-muted-foreground">Every receipt is emailed to you.</p>
      ) : null}
      {paidAtStripe ? (
        <div className="mt-2">
          <BillingPortalButton variant="link" />
        </div>
      ) : null}
    </ProfileCard>
  );
}
