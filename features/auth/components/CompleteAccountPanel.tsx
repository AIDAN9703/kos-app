"use client";

import { useRouter } from "next/navigation";

import type { AccountDetails } from "@/shared/lib/auth/account-details";
import { signOutAndGoHome } from "@/shared/lib/auth/auth-client";
import { afterSignInHref } from "../client/safe-redirect";
import { CompleteAccountForm } from "./CompleteAccountForm";

/**
 * /complete-account's card: the form, then on through /after-sign-in to the
 * page asked for, or the person's own area. Signing out is the only other way
 * off it.
 */
export function CompleteAccountPanel({
  account,
  callbackUrl,
}: {
  account: AccountDetails;
  callbackUrl?: string;
}) {
  const router = useRouter();
  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 text-center">
        <h1 className="text-xl font-semibold text-primary">Complete your account</h1>
        <p className="mt-1 text-sm text-slate-500">A few details and you&apos;re all set.</p>
      </div>
      <CompleteAccountForm
        account={account}
        onDone={() => {
          router.push(afterSignInHref(callbackUrl));
          router.refresh();
        }}
      />
      <button
        type="button"
        onClick={() => void signOutAndGoHome()}
        className="mt-5 w-full text-center text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        Sign out
      </button>
    </div>
  );
}
