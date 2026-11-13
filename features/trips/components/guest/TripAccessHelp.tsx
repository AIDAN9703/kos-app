import Link from "next/link";

import { VerifyEmailStep } from "@/features/auth/components/VerifyEmailStep";
import { SignOutButton } from "@/features/auth/components/SignOutButton";
import { ArrowLink } from "@/features/profile/components/ArrowLink";
import { Button } from "@/shared/components/ui/button";

/**
 * A trip link the signed-in person can't open. Their trips are the ones sent
 * to their email, so an unverified email verifies first (then the trip links
 * to the account); otherwise they may be signed in with another email. It
 * never says whether the trip exists.
 */
export function TripAccessHelp({
  email,
  emailVerified,
}: {
  email: string;
  emailVerified: boolean;
}) {
  return (
    <div className="max-w-xl">
      <ArrowLink href="/profile/trips" direction="back">
        All trips
      </ArrowLink>
      <div className="mt-6">
        <h1 className="text-display font-semibold">We can&apos;t show this trip</h1>
        <p className="mt-2 text-body text-muted-foreground">
          {emailVerified ? (
            <>
              You&apos;re signed in as{" "}
              <span className="font-semibold text-foreground">{email}</span>. If the trip was sent
              to another email, sign out and sign in with that one.
            </>
          ) : (
            <>
              Trips open for the email they were sent to. Verify{" "}
              <span className="font-semibold text-foreground">{email}</span> and we&apos;ll find
              yours.
            </>
          )}
        </p>
      </div>
      {emailVerified ? (
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          <SignOutButton />
          <Button asChild variant="link">
            <Link href="/faq#contact">Contact us</Link>
          </Button>
        </div>
      ) : (
        <div className="mt-6">
          <VerifyEmailStep email={email} reason="see" />
        </div>
      )}
    </div>
  );
}
