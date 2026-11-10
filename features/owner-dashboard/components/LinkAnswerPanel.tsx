"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { agreeToTextsByLinkAction } from "@/features/trips/owner-answer.actions";
import { Button } from "@/shared/components/ui/button";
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
  booked,
}: {
  token: string;
  boatName: string;
  dayLabel: string;
  textsOn: boolean;
  /** The guest has paid: nothing to block, and KOS confirms the booking after a yes. */
  booked: boolean;
}) {
  const [after, setAfter] = useState<{ outcome: AnswerOutcomeData; answer: "YES" | "NO" } | null>(
    null
  );
  const [texts, setTexts] = useState(textsOn);
  const [textError, setTextError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!after) {
    return (
      <AnswerButtons
        via={{ kind: "link", token }}
        boatName={boatName}
        dayLabel={dayLabel}
        booked={booked}
        onAnswered={(outcome, answer) => setAfter({ outcome, answer })}
      />
    );
  }

  const o = after.outcome;
  const line =
    o.outcome === "YES"
      ? o.tripConfirmed
        ? "You said yes · the charter is confirmed"
        : booked
          ? "You said yes · KOS confirms the booking"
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
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-full bg-success-soft text-success"
        >
          <Check className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-lg font-semibold text-foreground">
            Thanks. KOS will take it from here.
          </p>
          <p className="text-sm text-muted-foreground">{line}</p>
        </div>
      </div>
      {textsOn ? null : (
        <label className="flex items-start gap-2.5 border-t border-glass-border pt-4 text-[15px] text-foreground">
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
            <span className="block text-[13px] text-muted-foreground">Reply STOP anytime.</span>
            {textError ? (
              <span className="block text-[13px] text-destructive">{textError}</span>
            ) : null}
          </span>
        </label>
      )}
      <div className="flex flex-col gap-2">
        <Button asChild variant="glass" size="pill" className="w-full">
          <Link href="/owner">See all your charters</Link>
        </Button>
        <p className="text-center text-[13px] text-muted-foreground">Sign in, or set up a login</p>
      </div>
    </div>
  );
}
