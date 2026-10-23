"use client";

import { useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { signInSchema } from "@/features/_validation/validations";
import { authClient } from "@/shared/lib/auth/auth-client";
import { continueWithGoogle, signInWithEmail } from "../client/email-auth";
import { safeRedirectPath } from "../client/safe-redirect";
import AuthForm from "./AuthForm";
import { authMenuButtonClass } from "./auth-ui";
import { EmailCodeSignIn } from "./EmailCodeSignIn";
import { PhoneCodeSignIn } from "./PhoneCodeSignIn";

type Method = "code" | "phone" | "password";

const noSubscription = () => () => {};

/** Messages for ?error= codes Better Auth sends back after a failed Google sign-in. */
function googleErrorMessage(code: string | null): string | null {
  if (!code) return null;
  if (code === "account_not_linked") {
    return "This email already has an account. Sign in with a code by email, then connect Google in Account settings.";
  }
  if (code === "banned")
    return "This account is suspended. Contact us if you think that's a mistake.";
  return "Google sign-in didn't work. Please try again.";
}

/**
 * Every way in, on one card: a code by email first (it signs up a new email
 * too), then Google, a code by text, or a password. After signing in the
 * person goes back to `callbackUrl` (same site only), or stays put with
 * `onSignedIn` when the panel sits inside a page.
 */
export function SignInPanel({
  callbackUrl = "/",
  defaultEmail,
  googleError,
  onSignedIn,
  compact = false,
}: {
  callbackUrl?: string;
  defaultEmail?: string;
  /** Better Auth's ?error= after a failed Google sign-in. */
  googleError?: string | null;
  onSignedIn?: () => void;
  /** Lighter chrome, for a panel inside another page. */
  compact?: boolean;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<Method>("code");
  const target = safeRedirectPath(callbackUrl);
  // From a cookie only the browser can read; null during the server render.
  const lastMethod = useSyncExternalStore(
    noSubscription,
    () => authClient.getLastUsedLoginMethod(),
    () => null
  );
  const googleMessage = googleErrorMessage(googleError ?? null);

  const done = () => {
    if (onSignedIn) {
      onSignedIn();
      router.refresh();
      return;
    }
    router.push(target);
    router.refresh();
  };

  return (
    <div
      className={
        compact ? "w-full" : "rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8"
      }
    >
      {compact ? null : (
        <div className="mb-6 text-center">
          <h1 className="text-xl font-semibold text-primary">Sign in or create an account</h1>
          <p className="mt-1 text-sm text-slate-500">
            We&apos;ll email you a code. No password needed.
          </p>
        </div>
      )}

      {googleMessage ? (
        <p className="mb-4 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {googleMessage}
        </p>
      ) : null}

      {method === "code" ? (
        <EmailCodeSignIn defaultEmail={defaultEmail} onSuccess={done} />
      ) : method === "phone" ? (
        <PhoneCodeSignIn onSuccess={done} />
      ) : (
        <AuthForm
          type="SIGN_IN"
          schema={signInSchema}
          defaultValues={{ email: defaultEmail ?? "", password: "" }}
          onSubmit={signInWithEmail}
          embeddedCallbackUrl={target}
          variant="embedded"
          hideHeading
          hideGoogle
        />
      )}

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-slate-200" />
        <span className="text-xs uppercase tracking-wide text-slate-400">or</span>
        <div className="h-px flex-1 bg-slate-200" />
      </div>

      <div className="space-y-2.5">
        <button
          type="button"
          onClick={() => continueWithGoogle(target)}
          className={`${authMenuButtonClass} gap-2.5`}
        >
          <Image src="/icons/google.svg" alt="" width={18} height={18} className="shrink-0" />
          Continue with Google
          {lastMethod === "google" ? <LastUsed /> : null}
        </button>
        <div className="grid grid-cols-2 gap-2.5">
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

      {compact ? null : (
        <p className="mt-6 text-center text-xs leading-5 text-slate-500">
          By continuing you agree to our{" "}
          <Link href="/terms-of-service" className="font-medium text-primary hover:underline">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="font-medium text-primary hover:underline">
            Privacy Policy
          </Link>
          .
        </p>
      )}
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
