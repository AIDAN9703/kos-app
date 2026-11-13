import Link from "next/link";
import { Button } from "@/shared/components/ui/button";

/**
 * A guest with no trips yet, on the overview and on My trips: what the
 * account is for, and the two ways to a first trip (book a boat, or ask the
 * team to plan one). Until their email is confirmed, it also says why a trip
 * sent to it isn't here yet.
 */
export function EmptyTripsCard({ emailVerified }: { emailVerified: boolean }) {
  return (
    <div className="rounded-card bg-muted px-6 py-10 sm:px-10 sm:py-12">
      <h2 className="text-heading font-semibold">Your first day on the water starts here</h2>
      <p className="mt-2 max-w-lg text-body text-muted-foreground">
        Pick a boat, a date and a time. Every trip you book or request shows up here, with its
        details, payments and messages in one place.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/boats/search">Find a boat</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/#request-to-book">Ask us to plan it</Link>
        </Button>
      </div>
      {emailVerified ? null : (
        // Trips are matched to a confirmed email, so one sent to this address waits for that.
        <p className="mt-6 text-meta text-muted-foreground">
          Got a quote or a booking by email?{" "}
          <Link
            href="/profile/settings?confirm=code"
            className="font-semibold text-foreground underline underline-offset-4"
          >
            Confirm your email
          </Link>{" "}
          and it shows up here.
        </p>
      )}
    </div>
  );
}
