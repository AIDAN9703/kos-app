"use client";

import { useEffect, useEffectEvent } from "react";
import { Loader2 } from "lucide-react";

import { CompleteAccountForm } from "@/features/auth/components/CompleteAccountForm";
import { SignInWays } from "@/features/auth/components/SignInWays";
import { VerifyEmailStep } from "@/features/auth/components/VerifyEmailStep";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { missingDetails, type AccountDetails } from "@/shared/lib/auth/account-details";
import { useSession } from "@/shared/lib/auth/auth-client";
import { useIsMobile } from "@/shared/lib/hooks/use-mobile";

/** This page again, with the discount code in its link (the page fills it in from there). */
function pageWithCode(code: string | null): string {
  const query = new URLSearchParams(window.location.search);
  if (code) query.set("code", code);
  else query.delete("code");
  return `${window.location.pathname}?${query}`;
}

/**
 * What still stands between the person and booking: signing in, then a
 * confirmed email (rule 2.2), then a name and a phone number
 * (missingDetails). "loading" until the browser knows whether they're
 * signed in.
 */
export function accountStep(
  user: (AccountDetails & { emailVerified: boolean }) | null,
  loading: boolean
): "loading" | "sign-in" | "email" | "details" | "done" {
  if (!user) return loading ? "loading" : "sign-in";
  if (!user.emailVerified) return "email";
  return missingDetails(user) ? "details" : "done";
}

/**
 * Opened when someone presses the booking page's button and we don't yet know
 * who's booking or how to reach them: a dialog on desktop, a drawer that
 * comes most of the way up on a phone. It is the site's one way in, shown in
 * place, and the browser's session moves it from step to step:
 *
 * 1. Not signed in: every way in (SignInWays). A code by email signs them in
 *    or makes their account on the spot, already confirmed (rule 2.2).
 * 2. Signed in, email not confirmed (a text-code or password sign-up): the
 *    emailed code (VerifyEmailStep).
 * 3. The account lacks a name or a phone number: just those
 *    (CompleteAccountForm), which also reach the guest's record.
 *
 * With nothing left, `onDone` carries on with the booking, so they never
 * leave the page. Google does leave it, and comes back here through
 * /after-sign-in, with `code` in the link. With `codeOnly` they sign in so
 * the page can check a discount code that is for certain guests; nothing is
 * booked after.
 */
export function AccountDialog({
  open,
  onOpenChange,
  instant,
  code,
  codeOnly,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Booking and paying now, not sending a request: for the sentence under the title. */
  instant: boolean;
  /** Their discount code: Google leaves the page, and comes back with it. */
  code: string | null;
  /** Signing in only so `code` can be checked. */
  codeOnly: boolean;
  onDone: () => void;
}) {
  const isMobile = useIsMobile();
  const { data, isPending } = useSession();
  const user = data?.user ?? null;
  const step = accountStep(user, isPending);

  // Each step ends by refreshing the session, which is what moves this on.
  const carryOn = useEffectEvent(onDone);
  useEffect(() => {
    if (open && step === "done") carryOn();
  }, [open, step]);

  const next = instant ? "take you to pay" : "send your request";
  const title =
    step === "sign-in"
      ? "Sign in or create an account"
      : step === "email"
        ? "Almost there"
        : "Your details";
  const description =
    step === "sign-in"
      ? codeOnly
        ? `Sign in and we'll check ${code} for you.`
        : `One quick step, then we'll ${next}.`
      : step === "email"
        ? codeOnly
          ? `One quick check, then we'll try ${code}.`
          : "One quick check before you book."
        : codeOnly
          ? `Tell us who you are and we'll check ${code} for you.`
          : `One last thing, then we'll ${next}.`;

  // Built only while open: the Google link reads the page's address.
  const body = !open ? null : step === "sign-in" ? (
    <SignInWays callbackUrl={pageWithCode(code)} onSignedIn={() => undefined} lede={false} newTab />
  ) : step === "email" && user ? (
    <VerifyEmailStep email={user.email} reason="book" refresh={false} />
  ) : step === "details" && user ? (
    <CompleteAccountForm account={user} onDone={() => undefined} />
  ) : (
    <Loader2 className="mx-auto my-6 animate-spin text-muted-foreground" aria-label="Loading" />
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
        <DrawerContent className="max-h-[92dvh]">
          <DrawerHeader className="text-left">
            <DrawerTitle>{title}</DrawerTitle>
            <DrawerDescription>{description}</DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {body}
          </div>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}
