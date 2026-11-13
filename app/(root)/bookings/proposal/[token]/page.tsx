import Link from "next/link";
import { redirect } from "next/navigation";

import { resolveLegacyQuoteLink } from "@/features/trips/my-trips.data";
import { Button } from "@/shared/components/ui/button";

export const dynamic = "force-dynamic";

/**
 * An old proposal link. The trip it was for opens in the guest's account
 * now: they sign in with the email it was sent to (the proxy asks on the way)
 * and see it, with Pay, on /profile/trips/<id>.
 */
export default async function OldProposalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const tripId = await resolveLegacyQuoteLink(token);
  if (tripId) redirect(`/profile/trips/${tripId}`);
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center px-4 py-16 text-center">
      <h1 className="text-2xl font-bold tracking-tight text-primary">This link has expired</h1>
      <p className="mt-3 text-[15px] leading-7 text-slate-600">
        Your trips are in your account. Sign in with the email we wrote to, or contact us for a new
        link.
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
