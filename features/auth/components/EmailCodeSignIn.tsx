"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { useSession } from "@/shared/lib/auth/auth-client";
import { sendSignInCode, signInWithCode } from "../client/email-code";
import { authInputClass, authPrimaryButtonClass } from "./auth-ui";
import { OtpInput } from "./OtpInput";

/**
 * Sign in with a code by email: type the email, get a 6-digit code, type it.
 * A new email gets an account on the spot, already verified, so once it has
 * a name and a phone number (CompleteAccountForm) it can book and pay (Risk
 * 25: booking needs an account).
 */
export function EmailCodeSignIn({
  defaultEmail = "",
  onSuccess,
}: {
  defaultEmail?: string;
  onSuccess: () => void;
}) {
  const { refetch } = useSession();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState(defaultEmail);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const send = async (again = false) => {
    setBusy(true);
    setError(null);
    const problem = await sendSignInCode(email);
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    setCode("");
    setResent(again);
    setStep("code");
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    const problem = await signInWithCode(email, code);
    if (problem) {
      setBusy(false);
      setError(problem);
      return;
    }
    await refetch();
    onSuccess();
  };

  if (step === "email") {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) void send();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="sign-in-email" className="text-sm font-semibold text-foreground">
            Email
          </Label>
          <Input
            id="sign-in-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInputClass}
          />
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" className={authPrimaryButtonClass} disabled={busy || !email.trim()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Email me a code"}
        </Button>
      </form>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) void verify();
      }}
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        {resent ? "We sent a new code to " : "We sent a code to "}
        <span className="font-semibold text-foreground">{email.trim().toLowerCase()}</span>. It
        works for 10 minutes.
      </p>
      <div className="space-y-2">
        <Label className="text-sm font-semibold text-foreground">Code</Label>
        <OtpInput value={code} onChange={setCode} disabled={busy} />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" className={authPrimaryButtonClass} disabled={busy || code.length < 6}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Continue"}
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          onClick={() => {
            setStep("email");
            setError(null);
          }}
          className="font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          Use a different email
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void send(true)}
          className="font-medium text-primary transition-colors hover:underline disabled:opacity-50"
        >
          Send a new code
        </button>
      </div>
    </form>
  );
}
