"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MailCheck, Pencil } from "lucide-react";

import { changeEmailWithCode, requestEmailChangeCode } from "@/features/auth/client/email-code";
import { authPrimaryButtonClass } from "@/features/auth/components/auth-ui";
import { OtpInput } from "@/features/auth/components/OtpInput";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { useSession } from "@/shared/lib/auth/auth-client";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { emailSchema } from "@/shared/lib/validation/common";

/** Where the change is: the new address, then the code from the current inbox (a confirmed account), then the new inbox's. */
type Step = "address" | "current" | "new";

const quietButtonClass =
  "w-full text-center text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-50";

/**
 * The profile's Email row. Read, it's an EditableField row (the same label,
 * value, chip and pencil). The pencil opens the change, made with codes typed
 * here, signed in, never a link (AUTH-2):
 * 1. the new address, then "Email me a code";
 * 2. a confirmed account only: the code emailed to its current address, so
 *    someone with the session but not the inbox can't move the account;
 * 3. the code emailed to the new address. The email changes, confirmed, and
 *    the page refreshes to show it.
 * An unconfirmed account skips 2: its address may be a typo nobody reads, and
 * nothing is linked to it yet. Cancel leaves every step without changing
 * anything (an unused code just runs out). The server holds the same rules
 * (shared/lib/auth/auth.ts, approveEmailChangeFirst).
 */
export function EmailChangeField({
  email,
  verified,
  aside,
}: {
  email: string;
  verified: boolean;
  /** Read-mode chip next to the address: Verified, or Unverified · Verify. */
  aside?: ReactNode;
}) {
  const router = useRouter();
  const { refetch } = useSession();
  const { toast } = useToast();
  const [step, setStep] = useState<Step | null>(null);
  const [draft, setDraft] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const begin = () => {
    setDraft(email);
    setNewEmail("");
    setCode("");
    setError(null);
    setFieldError(null);
    setStep("address");
  };

  const cancel = () => {
    setStep(null);
    setCode("");
    setError(null);
    setFieldError(null);
  };

  /** Asks for the change: a code to the current address first (confirmed), else to the new one. */
  const ask = async (address: string, currentEmailCode = "") => {
    setBusy(true);
    setError(null);
    const asked = await requestEmailChangeCode(address, currentEmailCode);
    setBusy(false);
    if (asked.error !== null) {
      setError(asked.error);
      return;
    }
    setCode("");
    setStep(asked.next);
  };

  const submitAddress = async () => {
    const typed = draft.trim().toLowerCase();
    if (!emailSchema.safeParse(typed).success) {
      setFieldError("Enter a valid email address.");
      return;
    }
    if (typed === email.toLowerCase()) {
      setFieldError("That's already your email.");
      return;
    }
    setFieldError(null);
    setNewEmail(typed);
    await ask(typed);
  };

  const finish = async () => {
    setBusy(true);
    setError(null);
    const problem = await changeEmailWithCode(newEmail, code);
    if (problem) {
      setBusy(false);
      setError(problem);
      return;
    }
    await refetch();
    router.refresh();
    setBusy(false);
    setStep(null);
    toast({ title: "Email changed", description: `Your email is now ${newEmail}.` });
  };

  const description = verified
    ? "Your trips, links to pay and receipts go here. To change it, you'll enter a code from this address, then one from the new address."
    : "Your trips, links to pay and receipts go here. To change it, you'll enter a code we email to the new address.";

  if (step === null) {
    return (
      <div className="flex items-start justify-between gap-4 border-b border-border py-4 last:border-b-0">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">Email</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <p className="min-w-0 text-[15px] break-words text-foreground">{email}</p>
            {aside}
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
        </div>
        <button
          type="button"
          onClick={begin}
          aria-label="Edit email"
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
        >
          <Pencil className="size-3.5" />
        </button>
      </div>
    );
  }

  if (step === "address") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitAddress();
        }}
        className="border-b border-border py-4 last:border-b-0"
      >
        <Field label="Email" htmlFor="field-email" required error={fieldError}>
          <Input
            id="field-email"
            type="email"
            autoComplete="email"
            value={draft}
            disabled={busy}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? "field-email-message" : undefined}
            onChange={(e) => setDraft(e.target.value)}
          />
        </Field>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {verified ? (
            <>
              We&apos;ll email a code to{" "}
              <span className="font-medium text-foreground">{email}</span> to check it&apos;s you,
              then one to the new address. Nothing changes until you enter both.
            </>
          ) : (
            "We'll email a code to the new address. Your email changes once you enter it."
          )}
        </p>
        {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
        <div className="mt-4 flex items-center gap-2">
          <Button
            type="submit"
            size="pill-sm"
            disabled={busy || draft.trim().toLowerCase() === email.toLowerCase()}
          >
            {busy ? <Loader2 className="animate-spin" /> : null}
            {busy ? "Sending…" : "Email me a code"}
          </Button>
          <Button type="button" size="pill-sm" variant="glass" onClick={cancel} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  const fromCurrent = step === "current";
  return (
    <div className="border-b border-border py-4 last:border-b-0">
      <div className="space-y-4 rounded-2xl bg-slate-50 p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
            <MailCheck className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-foreground">
              {fromCurrent ? "First, check it's you" : "Confirm your new email"}
            </p>
            <p className="mt-0.5 text-sm leading-6 break-words text-muted-foreground">
              We emailed a code to{" "}
              <span className="font-medium text-foreground">{fromCurrent ? email : newEmail}</span>.
              It works for 10 minutes.{" "}
              {fromCurrent
                ? `Then we'll send one to ${newEmail}.`
                : "Your email changes once you enter it."}
            </p>
          </div>
        </div>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length < 6) return;
            void (fromCurrent ? ask(newEmail, code) : finish());
          }}
        >
          {/* A new key per step, so the code boxes start empty and take the focus. */}
          <OtpInput key={step} value={code} onChange={setCode} disabled={busy} />
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button
            type="submit"
            className={authPrimaryButtonClass}
            disabled={busy || code.length < 6}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : fromCurrent ? (
              "Continue"
            ) : (
              "Change email"
            )}
          </Button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void ask(newEmail)}
            className="w-full text-center text-sm font-medium text-primary hover:underline disabled:opacity-50"
          >
            Send a new code
          </button>
          {fromCurrent ? null : (
            <p className="text-center text-xs leading-5 text-muted-foreground">
              No code after a few minutes? Check your spam folder and the address. We don&apos;t
              send one to an address that&apos;s already used by a KOS Yachts account.
            </p>
          )}
          <button type="button" disabled={busy} onClick={cancel} className={quietButtonClass}>
            Cancel
          </button>
        </form>
      </div>
    </div>
  );
}
