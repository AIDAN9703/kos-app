"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { answerByLinkAction } from "@/features/trips/owner-answer.actions";
import { DECLINE_CHOICES } from "@/features/trips/owner-charter-view";
import type { OwnerDeclineReason } from "@/shared/domain/values";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { cn } from "@/shared/lib/utils/general-utils";
import { answerMyRequestAction } from "../owner.actions";

type Answer = { answer: "YES" } | { answer: "NO"; reason: OwnerDeclineReason; blockDates: boolean };
type Result = Awaited<ReturnType<typeof answerMyRequestAction>>;
export type AnswerOutcomeData = NonNullable<Result["data"]>;

/** Where the answer goes: the portal (signed in) or the answer link (the token is the key). */
export type AnswerVia = { kind: "portal"; tripBoatId: string } | { kind: "link"; token: string };

function send(via: AnswerVia, answer: Answer): Promise<Result> {
  return via.kind === "portal"
    ? answerMyRequestAction({ tripBoatId: via.tripBoatId, ...answer })
    : answerByLinkAction(via.token, answer);
}

/** What the owner reads after answering (PORTALS 9.11). */
function outcomeWords(o: AnswerOutcomeData): string {
  switch (o.outcome) {
    case "YES":
      return "Thanks. KOS will take it from here.";
    case "NO":
      return o.blocked
        ? "Thanks. The dates are blocked on your calendar."
        : "Thanks. KOS will take it from here.";
    case "DATE_TAKEN":
      return "That date was taken in the meantime. KOS will be in touch.";
    case "ALREADY":
      return "Your answer is already in.";
    case "CLOSED":
      return "This request is closed. Nothing to answer.";
  }
}

/**
 * Yes, I can (the primary pill: gold for staff, navy in the owner theme)
 * and Can't do it (glass), side by side (PORTALS 9.10–9.11). Can't do it opens the reason chips and "Block these
 * dates on my calendar", ticked for the first three reasons. `onAnswered`
 * gets the outcome (the answer link shows its own thanks). `declineOnly`: a
 * pre-approved owner told of a booking has only Can't do it (7.11).
 * `readOnly` (an admin's "Open as owner") shows the buttons turned off.
 */
export function AnswerButtons({
  via,
  boatName,
  dayLabel,
  onAnswered,
  declineOnly = false,
  readOnly = false,
  className,
}: {
  via: AnswerVia;
  boatName: string;
  /** "Nov 28", for the block line. */
  dayLabel: string;
  onAnswered?: (outcome: AnswerOutcomeData, answer: Answer["answer"]) => void;
  declineOnly?: boolean;
  readOnly?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState<OwnerDeclineReason | null>(null);
  const [block, setBlock] = useState(true);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function answer(a: Answer) {
    setError(null);
    start(async () => {
      const result = await send(via, a);
      if (!result.success || !result.data) {
        setError(
          result.success
            ? "Couldn't save your answer."
            : (result.error ?? "Couldn't save your answer.")
        );
        return;
      }
      if (onAnswered) onAnswered(result.data, a.answer);
      else setDone(outcomeWords(result.data));
      router.refresh();
    });
  }

  if (done) {
    return (
      <p
        role="status"
        className={cn("flex items-start gap-2 text-[15px] font-medium text-foreground", className)}
      >
        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
        {done}
      </p>
    );
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {declining ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="sr-only">Why can&apos;t {boatName} do it?</legend>
          <p aria-hidden className="text-[15px] font-semibold text-foreground">
            Why can&apos;t {boatName} do it?
          </p>
          <div className="flex flex-wrap gap-2">
            {DECLINE_CHOICES.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-pressed={reason === c.value}
                onClick={() => {
                  setReason(c.value);
                  setBlock(c.blocksByDefault);
                }}
                className={cn(
                  "h-10 rounded-full px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  reason === c.value
                    ? "bg-foreground text-background"
                    : "bg-glass-strong text-foreground ring-1 ring-glass-border ring-inset hover:bg-glass-hover"
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
          {reason && !declineOnly ? (
            <label className="flex items-start gap-2.5 text-sm text-foreground">
              <Checkbox
                checked={block}
                onCheckedChange={(on) => setBlock(on === true)}
                className="mt-0.5"
              />
              <span>
                Block these dates on my calendar
                <span className="block text-xs text-muted-foreground">
                  So KOS won&apos;t offer {boatName} for {dayLabel} again.
                </span>
              </span>
            </label>
          ) : null}
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant="glass"
              size="pill"
              className="w-full"
              disabled={pending}
              onClick={() => {
                setDeclining(false);
                setReason(null);
              }}
            >
              Back
            </Button>
            <Button
              type="button"
              size="pill"
              className="w-full"
              disabled={pending || !reason}
              onClick={() =>
                reason && answer({ answer: "NO", reason, blockDates: block && !declineOnly })
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : "Send"}
            </Button>
          </div>
        </fieldset>
      ) : (
        <div className={cn("grid gap-2.5", declineOnly ? "grid-cols-1" : "grid-cols-2")}>
          {declineOnly ? null : (
            <Button
              type="button"
              size="pill"
              className="w-full"
              disabled={pending || readOnly}
              onClick={() => answer({ answer: "YES" })}
            >
              {pending ? <Loader2 className="animate-spin" /> : <Check aria-hidden />}
              Yes, I can
            </Button>
          )}
          <Button
            type="button"
            variant="glass"
            size="pill"
            className="w-full"
            disabled={pending || readOnly}
            onClick={() => setDeclining(true)}
          >
            Can&apos;t do it
          </Button>
        </div>
      )}
      {readOnly ? (
        <p className="text-[13px] text-muted-foreground">Read-only: answering is off here.</p>
      ) : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
