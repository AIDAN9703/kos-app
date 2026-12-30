"use client";

import { useRouter } from "next/navigation";

import { googleErrorMessage } from "../client/google-error";
import { afterSignInHref } from "../client/safe-redirect";
import { SignInWays } from "./SignInWays";

/**
 * The sign-in page's card: every way in (SignInWays), each finishing at
 * /after-sign-in. That sends a guest whose account lacks a name or a phone
 * number to give them first (/complete-account), and everyone on to
 * `callbackUrl` (same site only), or with none to their own area.
 */
export function SignInPanel({
  callbackUrl,
  defaultEmail,
  googleError,
}: {
  callbackUrl?: string;
  defaultEmail?: string;
  /** Better Auth's ?error= after a failed Google sign-in. */
  googleError?: string | null;
}) {
  const router = useRouter();
  const googleMessage = googleErrorMessage(googleError ?? null);

  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <h1 className="mb-1 text-center text-xl font-semibold text-primary">
        Sign in or create an account
      </h1>

      {googleMessage ? (
        <p className="my-4 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {googleMessage}
        </p>
      ) : null}

      <SignInWays
        callbackUrl={callbackUrl}
        defaultEmail={defaultEmail}
        onSignedIn={() => {
          router.push(afterSignInHref(callbackUrl));
          router.refresh();
        }}
      />
    </div>
  );
}
