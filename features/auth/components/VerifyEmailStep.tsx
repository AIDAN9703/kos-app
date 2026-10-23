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
 * "Verify your email" before booking or paying (rule 2.2): a trip links to an
 * account only through a proven email. Sends a 6-digit code to the account's
 * email and checks it, then refreshes the page so the server sees the
 * verified account. `onVerified` runs after that, to carry on (pay, book).
 */
export function VerifyEmailStep({
  email,
  reason = "book",
  onVerified,
  className,
}: {
  email: string;
  /** What it unlocks, for the sentence: "to book", "to pay", "to see this trip". */
  reason?: "book" | "pay" | "see";
  onVerified?: () => void;
  className?: string;
}) {
  const router = useRouter();
  const { refetch } = useSession();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const purpose = reason === "pay" ? "to pay" : reason === "see" ? "to see this trip" : "to book";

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
    router.refresh();
    setBusy(false);
    onVerified?.();
  };

  return (
    <div className={cn("space-y-4 rounded-2xl bg-slate-50 p-5", className)}>
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
          <MailCheck className="size-4" aria-hidden />
        </span>
        <div>
          <p className="font-semibold text-foreground">Verify your email {purpose}</p>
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
                <span className="font-medium text-foreground">{email}</span>. It&apos;s where your
                trip and receipts go.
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
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify email"}
          </Button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void send()}
            className="w-full text-center text-sm font-medium text-primary hover:underline disabled:opacity-50"
          >
            Send a new code
          </button>
        </form>
      ) : (
        <>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="button" className={authPrimaryButtonClass} disabled={busy} onClick={send}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Email me a code"}
          </Button>
        </>
      )}
    </div>
  );
}
