"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { agreeToTextsByLinkAction } from "@/features/trips/owner-answer.actions";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { AnswerButtons, type AnswerOutcomeData } from "./AnswerButtons";

/**
 * The answer link's answer (PORTALS 9.11, no login): Yes, I can or Can't do
 * it, then "Thanks. KOS will take it from here.", "Text me future requests"
 * (sets the owner's text consent) and "See all your charters".
 */
export function LinkAnswerPanel({
  token,
  boatName,
  dayLabel,
  textsOn,
  declineOnly = false,
}: {
  token: string;
  boatName: string;
  dayLabel: string;
  textsOn: boolean;
  /** A pre-approved owner told of a booking: Can't do it only (7.11). */
  declineOnly?: boolean;
}) {
  const [after, setAfter] = useState<{ outcome: AnswerOutcomeData; answer: "YES" | "NO" } | null>(null);
  const [texts, setTexts] = useState(textsOn);
  const [textError, setTextError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!after) {
    return (
      <AnswerButtons
        via={{ kind: "link", token }}
        boatName={boatName}
        dayLabel={dayLabel}
        declineOnly={declineOnly}
        onAnswered={(outcome, answer) => setAfter({ outcome, answer })}
      />
    );
  }

  const o = after.outcome;
  const line =
    o.outcome === "YES"
      ? o.tripConfirmed
        ? "You said yes · the charter is confirmed"
        : "You said yes · waiting on the guest to pay"
      : o.outcome === "NO"
        ? o.blocked
          ? "You said you can't do it · the dates are blocked"
          : "You said you can't do it"
        : o.outcome === "DATE_TAKEN"
          ? "That date was taken in the meantime. KOS will be in touch."
          : o.outcome === "ALREADY"
            ? "Your answer was already in."
            : "This request is closed.";

  return (
    <div role="status" className="flex flex-col gap-4">
      <div>
        <p className="text-lg font-semibold text-foreground">Thanks. KOS will take it from here.</p>
        <p className="text-sm text-muted-foreground">{line}</p>
      </div>
      {textsOn ? null : (
        <label className="flex items-start gap-2.5 rounded-2xl bg-glass-inset p-4 text-sm text-foreground">
          <Checkbox
            checked={texts}
            disabled={pending || texts}
            onCheckedChange={(on) => {
              if (on !== true) return;
              setTextError(null);
              start(async () => {
                const result = await agreeToTextsByLinkAction(token);
                if (result.success) setTexts(true);
                else setTextError(result.error ?? "Couldn't save that.");
              });
            }}
            className="mt-0.5"
          />
          <span>
            Text me future requests
            <span className="block text-xs text-muted-foreground">Reply STOP anytime.</span>
            {textError ? <span className="block text-xs text-destructive">{textError}</span> : null}
          </span>
        </label>
      )}
      <Link
        href="/owner"
        className="flex h-12 items-center justify-center rounded-full border border-glass-border bg-glass-strong px-6 text-sm font-semibold text-foreground transition-[filter] hover:brightness-125"
      >
        See all your charters
      </Link>
      <p className="-mt-2 text-center text-xs text-muted-foreground">Sign in, or set up a login</p>
    </div>
  );
}
