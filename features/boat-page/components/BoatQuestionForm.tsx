"use client";

import { useId, useState } from "react";
import Link from "next/link";

import { submitBoatQuestionAction } from "@/features/inquiries/public-inquiry.actions";
import { EmailOffersLine } from "@/features/marketing/components/public/EmailOffersLine";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/components/ui/dialog";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";

const EMPTY = { name: "", email: "", phone: "", date: "", guests: "", message: "" };

/** One labelled box of the form, with its error under it. */
function TextField({
  label,
  optional,
  error,
  ...props
}: { label: string; optional?: boolean; error?: string } & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} optional={optional} error={error}>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-message` : undefined}
        {...props}
      />
    </Field>
  );
}

/**
 * A question to the team about one boat. No account needed (rule 5.1); it
 * lands as a lead with the boat on it, and the team replies within 24 hours.
 * Once sent, the form gives way to a line saying so.
 */
export function BoatQuestionForm({ boatId, boatName }: { boatId: string; boatName: string }) {
  const [values, setValues] = useState(EMPTY);
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const questionId = useId();

  const field = (key: keyof typeof EMPTY) => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) =>
      setValues((v) => ({ ...v, [key]: event.target.value })),
    error: fieldErrors[key]?.[0],
  });

  async function submit() {
    setBusy(true);
    setError(null);
    const result = await submitBoatQuestionAction({
      boatId,
      ...values,
      termsAgreed: terms,
    }).catch(() => null);
    setBusy(false);
    if (result?.success) return setSent(true);
    setError(result?.error ?? "We couldn't send that. Please try again.");
    setFieldErrors(result?.fieldErrors ?? {});
  }

  if (sent) {
    return (
      <div role="status">
        <p className="text-lg font-semibold text-foreground">Question sent</p>
        <p className="mt-1 text-[15px] leading-6 text-muted-foreground">
          Thanks. We&apos;ll reply about {boatName} within 24 hours.
        </p>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <TextField label="Name" autoComplete="name" {...field("name")} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField label="Email" type="email" autoComplete="email" {...field("email")} />
        <TextField label="Phone" optional type="tel" autoComplete="tel" {...field("phone")} />
        <TextField label="Date" optional type="date" {...field("date")} />
        <TextField label="Guests" optional type="number" min={1} {...field("guests")} />
      </div>
      <Field label="Your question" htmlFor={questionId} error={fieldErrors.message?.[0]}>
        <Textarea
          id={questionId}
          value={values.message}
          onChange={(event) => setValues((v) => ({ ...v, message: event.target.value }))}
          aria-invalid={fieldErrors.message ? true : undefined}
          aria-describedby={fieldErrors.message ? `${questionId}-message` : undefined}
        />
      </Field>

      <label className="flex items-start gap-2.5 text-xs leading-5 text-muted-foreground">
        <Checkbox
          checked={terms}
          onCheckedChange={(checked) => setTerms(checked === true)}
          className="mt-0.5"
        />
        <span>
          I agree to the{" "}
          <Link href="/terms-of-service" className="font-medium text-primary hover:underline">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="font-medium text-primary hover:underline">
            Privacy Policy
          </Link>
        </span>
      </label>
      <EmailOffersLine line="also" />

      {(fieldErrors.termsAgreed?.[0] ?? error) ? (
        <p role="alert" className="text-sm text-destructive">
          {fieldErrors.termsAgreed?.[0] ?? error}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={busy} className="w-full">
        {busy ? "Sending…" : "Send question"}
      </Button>
    </form>
  );
}

/** "Ask about this boat": the question form in a dialog, for a boat that can also be booked. */
export function AskAboutBoat({ boatId, boatName }: { boatId: string; boatName: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary" size="chip">
          Ask about this boat
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle>Ask about {boatName}</DialogTitle>
          <DialogDescription>
            A question about the boat, a date or something special you have in mind. We reply within
            24 hours.
          </DialogDescription>
        </DialogHeader>
        <BoatQuestionForm boatId={boatId} boatName={boatName} />
      </DialogContent>
    </Dialog>
  );
}
