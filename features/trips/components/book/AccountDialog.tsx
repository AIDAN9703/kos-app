"use client";

import { useId, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { continueWithGoogle } from "@/features/auth/client/email-auth";
import {
  sendSignInCode,
  sendVerifyCode,
  signInWithCode,
  verifyEmailWithCode,
} from "@/features/auth/client/email-code";
import { OtpInput } from "@/features/auth/components/OtpInput";
import { updateAccountDetails } from "@/features/profile/account.actions";
import { Button } from "@/shared/components/ui/button";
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
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { useIsMobile } from "@/shared/lib/hooks/use-mobile";

/**
 * "Your details", asked for when someone who isn't signed in presses the
 * booking page's button: a dialog on desktop, a drawer that comes most of the
 * way up on a phone. They give their name and email, then the 6-digit code we
 * email them, which signs them in or makes their account on the spot
 * (already verified, rule 2.2, and named as typed). `onDone` then carries on with the booking, so
 * they never leave the page. Someone signed in whose email isn't proven yet
 * (`unverifiedEmail`) only types the code, and someone signed in whose
 * account has no name yet (`nameOnly`: it was made by a code on the sign-in
 * page) only gives their name. With `codeOnly` they sign in so the page can
 * check a discount code that is for certain guests; nothing is booked after.
 */
export function AccountDialog({
  open,
  onOpenChange,
  unverifiedEmail,
  nameOnly,
  instant,
  code,
  codeOnly,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  unverifiedEmail: string | null;
  nameOnly: boolean;
  /** Booking and paying now, not sending a request: for the sentence under the title. */
  instant: boolean;
  /** Their discount code: Google leaves the page, and comes back with it. */
  code: string | null;
  /** Signing in only so `code` can be checked. */
  codeOnly: boolean;
  onDone: () => void;
}) {
  const isMobile = useIsMobile();
  const title = unverifiedEmail ? "Confirm your email" : "Your details";
  const description = unverifiedEmail
    ? codeOnly
      ? `One quick check, then we'll try ${code}.`
      : "One quick check before you book."
    : codeOnly
      ? `Tell us who you are and we'll check ${code} for you.`
      : `Almost there. Tell us who's booking and we'll ${instant ? "take you to pay" : "send your request"}.`;
  const step = nameOnly ? (
    <NameStep onDone={onDone} />
  ) : (
    <AccountStep unverifiedEmail={unverifiedEmail} code={code} onDone={onDone} />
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
            {step}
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
        {step}
      </DialogContent>
    </Dialog>
  );
}

/** A name typed all in lower case gets its capitals ("chad johnson" reads "Chad Johnson"); any other is kept as typed. */
function tidyName(typed: string): string {
  const name = typed.trim();
  return name === name.toLowerCase()
    ? name.replace(/(^|[\s-])\p{L}/gu, (start) => start.toUpperCase())
    : name;
}

/** First and last name, side by side. */
function NameFields({
  id,
  firstName,
  lastName,
  onFirstName,
  onLastName,
}: {
  id: string;
  firstName: string;
  lastName: string;
  onFirstName: (value: string) => void;
  onLastName: (value: string) => void;
}) {
  return (
    <>
      <Field label="First name" htmlFor={`${id}-first`}>
        <Input
          id={`${id}-first`}
          autoComplete="given-name"
          required
          value={firstName}
          onChange={(event) => onFirstName(event.target.value)}
        />
      </Field>
      <Field label="Last name" htmlFor={`${id}-last`}>
        <Input
          id={`${id}-last`}
          autoComplete="family-name"
          required
          value={lastName}
          onChange={(event) => onLastName(event.target.value)}
        />
      </Field>
    </>
  );
}

/** Someone signed in whose account has no name: they give it, and the booking carries on. */
function NameStep({ onDone }: { onDone: () => void }) {
  const id = useId();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const result = await updateAccountDetails({
      firstName: tidyName(firstName),
      lastName: tidyName(lastName),
    });
    if (!result.success) {
      setBusy(false);
      return setError(result.error ?? "We couldn't save that. Please try again.");
    }
    // Stays busy: the dialog closes and the booking carries on.
    onDone();
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <NameFields
          id={id}
          firstName={firstName}
          lastName={lastName}
          onFirstName={setFirstName}
          onLastName={setLastName}
        />
      </div>
      {error ? (
        <p role="alert" className="text-meta text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? <Loader2 className="animate-spin" aria-label="Saving" /> : "Continue"}
      </Button>
    </form>
  );
}

/** This page again, with the discount code in its link (the page fills it in from there). */
function pageWithCode(code: string | null): string {
  const query = new URLSearchParams(window.location.search);
  if (code) query.set("code", code);
  else query.delete("code");
  return `${window.location.pathname}?${query}`;
}

/** The dialog's two steps: who's booking (or just "email me a code"), then the code. */
function AccountStep({
  unverifiedEmail,
  code: offerCode,
  onDone,
}: {
  unverifiedEmail: string | null;
  code: string | null;
  onDone: () => void;
}) {
  const id = useId();
  const signedIn = unverifiedEmail !== null;
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState(unverifiedEmail ?? "");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    const problem = await (signedIn ? sendVerifyCode(email) : sendSignInCode(email));
    setBusy(false);
    if (problem) return setError(problem);
    setCode("");
    setSent(true);
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    // A new account is made with the name typed here; an existing one keeps its own.
    const problem = await (signedIn
      ? verifyEmailWithCode(email, code)
      : signInWithCode(email, code, {
          firstName: tidyName(firstName),
          lastName: tidyName(lastName),
        }));
    if (problem) {
      setBusy(false);
      return setError(problem);
    }
    // Stays busy: the dialog closes and the booking carries on.
    onDone();
  }

  const problem = error ? (
    <p role="alert" className="text-meta text-destructive">
      {error}
    </p>
  ) : null;

  if (sent) {
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void confirm();
        }}
      >
        <p className="text-body text-foreground">
          Enter the 6-digit code we sent to{" "}
          <span className="font-semibold">{email.trim().toLowerCase()}</span>. It works for 10
          minutes.
        </p>
        <OtpInput value={code} onChange={setCode} disabled={busy} />
        {problem}
        <Button type="submit" size="lg" className="w-full" disabled={busy || code.length < 6}>
          {busy ? <Loader2 className="animate-spin" aria-label="Checking" /> : "Confirm"}
        </Button>
        {/* Reversed, so "Send a new code" keeps the right side with or without the other. */}
        <div className="flex flex-row-reverse items-center justify-between">
          <Button type="button" variant="link" size="sm" disabled={busy} onClick={send}>
            Send a new code
          </Button>
          {signedIn ? null : (
            <Button type="button" variant="link" size="sm" onClick={() => setSent(false)}>
              Use a different email
            </Button>
          )}
        </div>
      </form>
    );
  }

  if (signedIn) {
    return (
      <div className="space-y-4">
        <p className="text-body text-foreground">
          We&apos;ll send a 6-digit code to <span className="font-semibold">{email}</span>.
        </p>
        {problem}
        <Button size="lg" className="w-full" disabled={busy} onClick={send}>
          {busy ? <Loader2 className="animate-spin" aria-label="Sending" /> : "Email me a code"}
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <NameFields
          id={id}
          firstName={firstName}
          lastName={lastName}
          onFirstName={setFirstName}
          onLastName={setLastName}
        />
        <Field
          label="Email"
          htmlFor={`${id}-email`}
          hint="We'll email you a code to confirm it's you."
          className="col-span-2"
        >
          <Input
            id={`${id}-email`}
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            aria-describedby={`${id}-email-message`}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
      </div>
      {problem}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? <Loader2 className="animate-spin" aria-label="Sending" /> : "Continue"}
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="lg"
        className="w-full"
        onClick={() => continueWithGoogle(pageWithCode(offerCode))}
      >
        <Image src="/icons/google.svg" alt="" width={18} height={18} />
        Continue with Google
      </Button>
      <p className="text-center text-caption text-muted-foreground">
        By continuing you agree to our{" "}
        <Link href="/terms-of-service" target="_blank" className="underline">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" target="_blank" className="underline">
          Privacy Policy
        </Link>
        .
      </p>
    </form>
  );
}
