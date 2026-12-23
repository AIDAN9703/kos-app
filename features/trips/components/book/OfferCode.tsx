"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import type { QuotedOffer } from "@/features/offers/offer.types";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { formatCents } from "@/shared/money/cents";

export type AppliedCode = Extract<QuotedOffer, { ok: true }>;
export type RefusedCode = Extract<QuotedOffer, { ok: false }>;

/** A text button at the edge of its line, as tall as a thumb without taking the room. */
const TAP = "-my-3 h-11 px-0";

/**
 * The code in the booking page's price card, under the total: "Add promo code", the box to type one
 * in, why it doesn't work, or the code that's on with a way to take it off. What it takes off is a
 * line of the price above. The page (BookTripClient) asks the server and keeps the answer.
 */
export function OfferCode({
  applied,
  refused,
  typed,
  checking,
  disabled,
  unconfirmed,
  onTyped,
  onApply,
  onRemove,
  onSignIn,
}: {
  applied: AppliedCode | null;
  /** Why the code in the box doesn't work. */
  refused: RefusedCode | null;
  typed: string;
  /** The code in the box is being checked. */
  checking: boolean;
  /** The booking is on its way. */
  disabled: boolean;
  /** They're signed in, and only their email is left to confirm. */
  unconfirmed: boolean;
  onTyped: (typed: string) => void;
  onApply: () => void;
  onRemove: () => void;
  /** Opens the sign-in (or the email's code), for a code that needs one. */
  onSignIn: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** What was just pressed goes away: the first control of what replaces it takes the focus. */
  const refocus = useRef(false);
  const view = applied ? "on" : open || typed !== "" ? "box" : "ask";
  useEffect(() => {
    if (!refocus.current || checking) return;
    refocus.current = false;
    box.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, [checking, view]);

  const saves =
    applied && applied.savesCents > 0 ? `You save ${formatCents(applied.savesCents)}.` : null;

  let shown: React.ReactNode;
  if (applied) {
    shown = (
      <div className="flex items-start justify-between gap-4 text-meta">
        <div className="min-w-0">
          <p className="text-foreground">
            <span className="font-semibold">{applied.code} applied.</span> {saves}
          </p>
          {applied.note ? <p className="text-muted-foreground">{applied.note}</p> : null}
        </div>
        <Button
          type="button"
          variant="link"
          size="sm"
          className={TAP}
          aria-label={`Remove ${applied.code}`}
          disabled={disabled}
          onClick={() => {
            refocus.current = true;
            setOpen(false);
            onRemove();
          }}
        >
          Remove
        </Button>
      </div>
    );
  } else if (view === "box") {
    shown = (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (checking) return;
          refocus.current = true;
          // The text keeps the box open: it goes once the code is on.
          setOpen(false);
          onApply();
        }}
      >
        <Field label="Promo code" htmlFor={id} error={refused?.message}>
          <div className="flex gap-2">
            <Input
              id={id}
              value={typed}
              maxLength={40}
              required
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              readOnly={checking}
              aria-invalid={refused !== null}
              aria-describedby={refused ? `${id}-message` : undefined}
              onChange={(event) => {
                setOpen(true);
                onTyped(event.target.value);
              }}
            />
            <Button
              type="submit"
              variant="secondary"
              className="w-24"
              disabled={checking || disabled}
            >
              {checking ? <Loader2 className="animate-spin" aria-label="Checking" /> : "Apply"}
            </Button>
          </div>
        </Field>
        {refused?.reason === "SIGN_IN" ? (
          <Button type="button" variant="link" size="sm" className="h-11 px-0" onClick={onSignIn}>
            {unconfirmed ? "Confirm your email" : "Sign in"}
          </Button>
        ) : null}
      </form>
    );
  } else {
    shown = (
      <Button
        type="button"
        variant="link"
        size="sm"
        className={TAP}
        disabled={disabled}
        onClick={() => {
          refocus.current = true;
          setOpen(true);
        }}
      >
        Add promo code
      </Button>
    );
  }

  return (
    <div ref={box}>
      {shown}
      <p role="status" className="sr-only">
        {applied ? `${applied.code} applied. ${saves ?? ""}` : refused?.message}
      </p>
    </div>
  );
}
