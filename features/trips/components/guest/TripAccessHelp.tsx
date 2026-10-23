import Link from "next/link";

import { VerifyEmailStep } from "@/features/auth/components/VerifyEmailStep";
import { SignOutButton } from "@/features/auth/components/SignOutButton";
import { ArrowLink } from "@/features/profile/components/ArrowLink";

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
    <div className="max-w-xl space-y-6">
      <ArrowLink href="/profile/trips" direction="back">
        All trips
      </ArrowLink>
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-primary">
          We can&apos;t show this trip
        </h1>
        <p className="text-[15px] leading-7 text-slate-600">
          {emailVerified ? (
            <>
              You&apos;re signed in as <span className="font-semibold">{email}</span>. If the trip
              was sent to another email, sign out and sign in with that one.
            </>
          ) : (
            <>
              Trips open for the email they were sent to. Verify{" "}
              <span className="font-semibold">{email}</span> and we&apos;ll find yours.
            </>
          )}
        </p>
      </div>
      {emailVerified ? (
        <div className="flex flex-wrap items-center gap-3">
          <SignOutButton />
          <Link href="/contact" className="text-sm font-semibold text-primary hover:underline">
            Contact us
          </Link>
        </div>
      ) : (
        <VerifyEmailStep email={email} reason="see" />
      )}
    </div>
  );
}
