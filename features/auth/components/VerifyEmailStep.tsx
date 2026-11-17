"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MailCheck } from "lucide-react";

import { Button } from "@/shared/components/ui/button";
import { Label } from "@/shared/components/ui/label";
import { useSession } from "@/shared/lib/auth/auth-client";
import { cn } from "@/shared/lib/utils/general-utils";
import { sendVerifyCode, verifyEmailWithCode } from "../client/email-code";
import { authPrimaryButtonClass } from "./auth-ui";
import { OtpInput } from "./OtpInput";

/**
 * "Verify your email" before paying or seeing a trip (rule 2.2): a trip links
 * to an account only through a proven email. Sends a 6-digit code to the
 * account's email and checks it, then refreshes the page so the server sees
 * the verified account. `onVerified` runs after that, to carry on (pay).
 * The booking page has its own step for this (AccountStep), which also signs
 * a visitor up.
 *
 * An email is confirmed only this way, signed in as the account: a code, never
 * a link (the server refuses the code from anyone else). Reason "confirm" is
 * the plain "Confirm your email" step: right after a password sign-up, and
 * profile's Verify. `onLater` adds a quiet way past it.
 */
export function VerifyEmailStep({
  email,
  reason,
  onVerified,
  onLater,
  laterLabel = "Later",
  refresh = true,
  className,
}: {
  email: string;
  /** What it unlocks, for the sentence: "to pay", "to see this trip"; "confirm" just confirms. */
  reason: "pay" | "see" | "confirm";
  onVerified?: () => void;
  /** A quiet button under the step that leaves it without confirming. */
  onLater?: () => void;
  laterLabel?: string;
  /**
   * Refresh the page's server data once verified (the default). Off when
   * `onVerified` moves on to another page itself, which refreshes there.
   */
  refresh?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const { refetch } = useSession();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirming = reason === "confirm";
  const title = confirming
    ? "Confirm your email"
    : `Verify your email ${reason === "pay" ? "to pay" : "to see this trip"}`;

  const send = async () => {
    setBusy(true);
    setError(null);
    const problem = await sendVerifyCode(email);
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    setCode("");
    setSent(true);
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    const problem = await verifyEmailWithCode(email, code);
    if (problem) {
      setBusy(false);
      setError(problem);
      return;
    }
    await refetch();
    if (refresh) router.refresh();
    setBusy(false);
    onVerified?.();
  };

  const later = onLater ? (
    <button
      type="button"
      disabled={busy}
      onClick={onLater}
      className="w-full text-center text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
    >
      {laterLabel}
    </button>
  ) : null;

  return (
    <div className={cn("space-y-4 rounded-2xl bg-slate-50 p-5", className)}>
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
          <MailCheck className="size-4" aria-hidden />
        </span>
        <div>
          <p className="font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 text-sm leading-6 text-muted-foreground">
            {sent ? (
              <>
                Enter the code we sent to{" "}
                <span className="font-medium text-foreground">{email}</span>. It works for 10
                minutes.
              </>
            ) : (
              <>
                We&apos;ll email a 6-digit code to{" "}
                <span className="font-medium text-foreground">{email}</span>.{" "}
                {confirming
                  ? "Confirming it keeps your trips and receipts with your account."
                  : "It's where your trip and receipts go."}
              </>
            )}
          </p>
        </div>
      </div>

      {sent ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6) void verify();
          }}
        >
          <Label className="sr-only">Code</Label>
          <OtpInput value={code} onChange={setCode} disabled={busy} />
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button
            type="submit"
            className={authPrimaryButtonClass}
            disabled={busy || code.length < 6}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : confirming ? (
              "Confirm email"
            ) : (
              "Verify email"
            )}
          </Button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void send()}
            className="w-full text-center text-sm font-medium text-primary hover:underline disabled:opacity-50"
          >
            Send a new code
          </button>
          {later}
        </form>
      ) : (
        <>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="button" className={authPrimaryButtonClass} disabled={busy} onClick={send}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Email me a code"}
          </Button>
          {later}
        </>
      )}
    </div>
  );
}
