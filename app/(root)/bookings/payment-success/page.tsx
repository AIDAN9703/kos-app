import Link from "next/link";
import { redirect } from "next/navigation";

import { verifyLegacyCheckout } from "@/features/payments/checkout.data";
import { Button } from "@/shared/components/ui/button";

export const dynamic = "force-dynamic";

/**
 * The old Stripe return address (?session_id=), for checkouts started before
 * the trip page took over. The payment is recorded here if Stripe says it's
 * paid (the webhook's path), then the guest goes to their trip, signing in on
 * the way; the trip page shows the receipt. Public: it shows nothing itself.
 */
export default async function OldPaymentSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string | string[] }>;
}) {
  const { session_id } = await searchParams;
  const sessionId = typeof session_id === "string" ? session_id : "";
  const { tripId } = await verifyLegacyCheckout(sessionId);
  if (tripId) {
    redirect(`/profile/trips/${tripId}?paid=${encodeURIComponent(sessionId)}`);
  }
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center px-4 py-16 text-center">
      <h1 className="text-2xl font-bold tracking-tight text-primary">
        We couldn&apos;t find that payment
      </h1>
      <p className="mt-3 text-[15px] leading-7 text-slate-600">
        If you paid, your receipt is in your inbox and your trip is in your account. If something
        looks wrong, contact us and we&apos;ll sort it out.
      </p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <Button asChild className="rounded-full px-6">
          <Link href="/profile/trips">My trips</Link>
        </Button>
        <Button asChild variant="secondary" className="rounded-full px-6">
          <Link href="/faq#contact">Contact us</Link>
        </Button>
      </div>
    </main>
  );
}
