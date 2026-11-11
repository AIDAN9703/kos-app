"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";

import { submitBoatQuestionAction } from "@/features/inquiries/public-inquiry.actions";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { Textarea } from "@/shared/components/ui/textarea";
import { cn } from "@/shared/lib/utils/general-utils";

const fieldClass =
  "h-11 rounded-xl border-0 bg-slate-100 shadow-none focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-slate-200";

/**
 * For a boat that can't be booked online yet (no price for any length): a
 * question to the team instead. No account needed (rule 5.1); the team
 * replies within 24 hours.
 */
export function BoatQuestionCard({
  boatId,
  boatName,
  bare = false,
}: {
  boatId: string;
  boatName: string;
  bare?: boolean;
}) {
  const [values, setValues] = useState({
    name: "",
    email: "",
    phone: "",
    date: "",
    guests: "",
    message: "",
  });
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [sent, setSent] = useState(false);
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    const result = await submitBoatQuestionAction({
      boatId,
      ...values,
      termsAgreed: terms,
    });
    setBusy(false);
    if (!result.success) {
      setError(result.error ?? "We couldn't send that.");
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }
    setSent(true);
  };

  const card = cn("w-full", !bare && "rounded-2xl bg-card p-5 shadow-sm ring-1 ring-border sm:p-6");

  if (sent) {
    return (
      <div className={card}>
        <span className="flex size-10 items-center justify-center rounded-full bg-primary/10">
          <Check className="size-5 text-primary" />
        </span>
        <h3 className="mt-3 text-lg font-semibold text-foreground">Question sent</h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Thanks. We&apos;ll reply about {boatName} within 24 hours.
        </p>
      </div>
    );
  }

  const fieldError = (key: string) =>
    fieldErrors[key]?.[0] ? (
      <p className="text-xs text-destructive">{fieldErrors[key][0]}</p>
    ) : null;

  return (
    <form
      className={card}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h3 className="text-lg font-semibold text-foreground">Ask about this boat</h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        {boatName} isn&apos;t bookable online yet. Tell us what you have in mind and we&apos;ll
        reply within 24 hours.
      </p>
      <div className="mt-5 space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="bq-name">Name</Label>
          <Input id="bq-name" className={fieldClass} value={values.name} onChange={set("name")} />
          {fieldError("name")}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bq-email">Email</Label>
            <Input
              id="bq-email"
              type="email"
              className={fieldClass}
              value={values.email}
              onChange={set("email")}
            />
            {fieldError("email")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bq-phone">Phone (optional)</Label>
            <Input
              id="bq-phone"
              type="tel"
              className={fieldClass}
              value={values.phone}
              onChange={set("phone")}
            />
            {fieldError("phone")}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="bq-date">Date</Label>
            <Input
              id="bq-date"
              type="date"
              className={fieldClass}
              value={values.date}
              onChange={set("date")}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bq-guests">Guests</Label>
            <Input
              id="bq-guests"
              type="number"
              min={1}
              className={fieldClass}
              value={values.guests}
              onChange={set("guests")}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bq-message">Your question</Label>
          <Textarea
            id="bq-message"
            className={`${fieldClass} min-h-[88px] resize-none pt-3`}
            value={values.message}
            onChange={set("message")}
          />
          {fieldError("message")}
        </div>
        <label className="flex items-start gap-2.5 text-xs leading-5 text-muted-foreground">
          <Checkbox
            checked={terms}
            onCheckedChange={(v) => setTerms(v === true)}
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
        {fieldError("termsAgreed")}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" disabled={busy} className="h-12 w-full rounded-xl font-semibold">
          {busy ? <Loader2 className="size-4 animate-spin" /> : "Send question"}
        </Button>
      </div>
    </form>
  );
}
