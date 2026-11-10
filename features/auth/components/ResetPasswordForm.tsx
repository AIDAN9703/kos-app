"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/shared/components/ui/button";
import { PasswordInput } from "@/shared/components/ui/password-input";
import { Label } from "@/shared/components/ui/label";
import { authClient } from "@/shared/lib/auth/auth-client";
import { passwordSchema } from "@/shared/lib/validation/common";
import { toast } from "@/shared/lib/hooks/use-toast";
import { afterSignInHref, withCallback } from "../client/safe-redirect";
import { DEACTIVATED_MESSAGE, isDeactivatedCode } from "../deactivated";
import { AuthCard } from "./AuthCard";

/** A good link (features/auth/reset-link.data.ts): its token, and whose it is. */
export interface ResetLinkProps {
  token: string;
  email: string;
  /** A login an admin made that has never signed in, choosing its first password. */
  setup: boolean;
}

/** Better Auth's two calls a link makes: `authClient`'s own, or stand-ins in a test. */
interface LinkClient {
  resetPassword(input: {
    newPassword: string;
    token: string;
  }): Promise<{ error: { code?: string; message?: string } | null }>;
  signIn: {
    email(input: {
      email: string;
      password: string;
    }): Promise<{ error: { code?: string; message?: string } | null }>;
  };
}

/** Where finishing a link ends: signed in, a dead link, a message, or saved but signed out. */
type LinkOutcome =
  | { kind: "signed-in"; href: string }
  | { kind: "expired" }
  | { kind: "message"; text: string }
  | { kind: "saved" };

/**
 * Better Auth's resetPassword saves the password (and signs the login out
 * everywhere), then signIn.email with it signs this browser in, both from
 * the browser so their rate limits count; /after-sign-in then takes the
 * person on to `callbackUrl` (same site only), else their own area.
 */
export async function finishLink(
  client: LinkClient,
  link: ResetLinkProps,
  password: string,
  callbackUrl: string | null = null
): Promise<LinkOutcome> {
  const reset = await client.resetPassword({ newPassword: password, token: link.token });
  if (reset.error) {
    if (reset.error.code === "INVALID_TOKEN") return { kind: "expired" };
    return {
      kind: "message",
      text: reset.error.message || "Couldn't save your password. Please try again.",
    };
  }
  const signIn = await client.signIn.email({ email: link.email, password });
  if (!signIn.error) return { kind: "signed-in", href: afterSignInHref(callbackUrl) };
  if (isDeactivatedCode(signIn.error.code)) return { kind: "message", text: DEACTIVATED_MESSAGE };
  return { kind: "saved" };
}

/**
 * Choose a password from a set-up or reset link, then be signed in
 * (finishLink). Someone else signed in here is told it signs them in as the
 * link's owner. With no good link, the code by email still works.
 */
export default function ResetPasswordForm({
  link,
  signedInAs = null,
  callbackUrl = null,
}: {
  link: ResetLinkProps | null;
  /** Someone else signed in in this browser: their email. */
  signedInAs?: string | null;
  /** The page to go on to once signed in (an owner invite's Forgot password). */
  callbackUrl?: string | null;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // The link ran out while the form was open.
  const [expired, setExpired] = useState(false);

  if (!link || expired) {
    return (
      <AuthCard title="This link has expired">
        <p className="text-center text-sm text-gray-600">
          Reset links work once, for one hour. Request a new one and use the latest email.
        </p>
        <p className="mt-6 text-center text-sm">
          <Link
            href={withCallback("/forgot-password", callbackUrl)}
            className="font-medium text-primary hover:underline"
          >
            Send a new link
          </Link>
        </p>
        <p className="mt-2 text-center text-sm">
          <Link
            href={withCallback("/sign-in", callbackUrl)}
            className="font-medium text-primary hover:underline"
          >
            Sign in with a code instead
          </Link>
        </p>
      </AuthCard>
    );
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const checked = passwordSchema.safeParse(password);
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? "Choose a stronger password.");
      return;
    }
    if (password !== confirm) {
      setError("The passwords don't match.");
      return;
    }

    setIsSubmitting(true);
    setError(null);
    const outcome = await finishLink(authClient, link, password, callbackUrl);
    if (outcome.kind === "signed-in") {
      // Stays busy while /after-sign-in sends them on.
      router.push(outcome.href);
      router.refresh();
      return;
    }
    setIsSubmitting(false);
    if (outcome.kind === "expired") setExpired(true);
    else if (outcome.kind === "message") setError(outcome.text);
    else {
      toast({ title: "Password saved", description: "Sign in with your new password." });
      router.push(withCallback("/sign-in", callbackUrl));
    }
  };

  return (
    <AuthCard
      title="Choose a password"
      subtitle={
        link.setup
          ? `For ${link.email}. You'll be signed in straight away.`
          : `For ${link.email}. You'll be signed in here and signed out on your other devices.`
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {signedInAs ? (
          <p className="rounded-xl bg-gray-100 px-3 py-2 text-sm text-gray-700">
            You&apos;re signed in here as {signedInAs}. Choosing a password signs you in as{" "}
            {link.email} instead.
          </p>
        ) : null}
        {/* For password managers: the login this password belongs to. */}
        <input
          type="email"
          name="email"
          autoComplete="username"
          value={link.email}
          readOnly
          hidden
        />
        <div className="space-y-2">
          <Label htmlFor="new-password" className="ml-1 text-sm font-medium text-gray-700">
            New password
          </Label>
          <PasswordInput
            id="new-password"
            required
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-10 text-sm"
          />
          <p className="ml-1 text-xs text-gray-500">
            At least 8 characters, with upper and lower case, a number and a symbol.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm-password" className="ml-1 text-sm font-medium text-gray-700">
            Confirm new password
          </Label>
          <PasswordInput
            id="confirm-password"
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            className="h-10 text-sm"
          />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button
          type="submit"
          disabled={isSubmitting}
          className="mt-2 h-11 w-full text-sm font-medium sm:h-10"
        >
          {isSubmitting ? "Saving…" : "Save and sign in"}
        </Button>
      </form>
    </AuthCard>
  );
}
