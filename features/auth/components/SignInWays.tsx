"use client";

import { useState, useSyncExternalStore } from "react";
import Image from "next/image";

import { signInSchema } from "@/features/auth/auth.validation";
import { EmailOffersLine } from "@/features/marketing/components/public/EmailOffersLine";
import { authClient } from "@/shared/lib/auth/auth-client";
import { continueWithGoogle, signInWithEmail } from "../client/email-auth";
import AuthForm from "./AuthForm";
import { authMenuButtonClass } from "./auth-ui";
import { EmailCodeSignIn } from "./EmailCodeSignIn";
import { PhoneCodeSignIn } from "./PhoneCodeSignIn";

type Method = "code" | "phone" | "password";

const noSubscription = () => () => {};

/** What's said above the way in that's showing. */
const LEDE: Record<Method, string> = {
  code: "We'll email you a code. No password needed.",
  phone: "We'll text you a code. No password needed.",
  password: "Sign in with your email and password.",
};

/**
 * Every way in, for a guest: a code by email first (a new email gets an
 * account on the spot, already confirmed), then a code by text, Google, or a
 * password. The one set of steps the sign-in page (SignInPanel) and the
 * booking page (AccountDialog) both show. `onSignedIn` runs once the browser
 * holds the session; Google leaves the page and comes back to `callbackUrl`
 * through /after-sign-in. What the new account still lacks (a name, a phone
 * number) is asked next by whoever shows this (CompleteAccountForm).
 */
export function SignInWays({
  callbackUrl,
  defaultEmail,
  onSignedIn,
  lede = true,
  newTab = false,
}: {
  callbackUrl?: string;
  defaultEmail?: string;
  onSignedIn: () => void;
  /** Say how the way in works above it. Off where a title already does (the booking page). */
  lede?: boolean;
  /** Open the terms in a new tab, keeping a half-made booking behind them. */
  newTab?: boolean;
}) {
  const [method, setMethod] = useState<Method>("code");
  // From a cookie only the browser can read; null during the server render.
  const lastMethod = useSyncExternalStore(
    noSubscription,
    () => authClient.getLastUsedLoginMethod(),
    () => null
  );

  return (
    <div>
      {lede ? <p className="mb-6 text-center text-sm text-slate-500">{LEDE[method]}</p> : null}

      {method === "code" ? (
        <EmailCodeSignIn defaultEmail={defaultEmail} onSuccess={onSignedIn} />
      ) : method === "phone" ? (
        <PhoneCodeSignIn onSuccess={onSignedIn} />
      ) : (
        <AuthForm
          type="SIGN_IN"
          schema={signInSchema}
          defaultValues={{ email: defaultEmail ?? "", password: "" }}
          onSubmit={signInWithEmail}
          onSignedIn={onSignedIn}
          hideGoogle
        />
      )}

      {/* Between the main button and the other ways in, most of which can make an account too. */}
      <EmailOffersLine line="agree" newTab={newTab} className="mt-4" />

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-slate-200" />
        <span className="text-xs uppercase tracking-wide text-slate-400">or</span>
        <div className="h-px flex-1 bg-slate-200" />
      </div>

      {/* The other code comes first: it is the next quickest way in. */}
      <div className="space-y-2.5">
        <div className={method === "password" ? "grid grid-cols-2 gap-2.5" : undefined}>
          {method !== "code" ? (
            <button type="button" className={authMenuButtonClass} onClick={() => setMethod("code")}>
              Code by email
            </button>
          ) : null}
          {method !== "phone" ? (
            <button
              type="button"
              className={authMenuButtonClass}
              onClick={() => setMethod("phone")}
            >
              Code by text
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => continueWithGoogle(callbackUrl)}
          className={`${authMenuButtonClass} gap-2.5`}
        >
          <Image src="/icons/google.svg" alt="" width={18} height={18} className="shrink-0" />
          Continue with Google
          {lastMethod === "google" ? <LastUsed /> : null}
        </button>
        {method !== "password" ? (
          <button
            type="button"
            className={authMenuButtonClass}
            onClick={() => setMethod("password")}
          >
            Password
            {lastMethod === "email" ? <LastUsed /> : null}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function LastUsed() {
  return (
    <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
      Last used
    </span>
  );
}
