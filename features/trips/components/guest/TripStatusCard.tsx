import type { ReactNode } from "react";
import Link from "next/link";
import { Check } from "lucide-react";

import type { MyTripVM } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { guestStatus, guestTimeline, primaryAction, type TimelineStep } from "./guest-status";

/** The trip is going well: requested or booked, with nothing overdue or unfinished. */
function onTrack(trip: MyTripVM): boolean {
  return (
    !trip.inCheckout &&
    !trip.overdue &&
    (trip.stage === "REQUESTED" || trip.stage === "RESERVED" || trip.stage === "CONFIRMED")
  );
}

/**
 * The top of the guest's trip page: where the trip stands, as the page's
 * title, and one sentence that never repeats it. Under them, what a payment
 * just did (`children`, back from checkout), then the one next action (pay,
 * directions on the day, or book again) and Message the team.
 */
export function TripStatus({
  trip,
  now,
  messagesHref,
  className,
  children,
}: {
  trip: MyTripVM;
  now: Date;
  messagesHref: string;
  /** Layout only. */
  className?: string;
  children?: ReactNode;
}) {
  const { headline, body } = guestStatus(trip, now);
  const action = primaryAction(trip, now);

  return (
    <header className={className}>
      {onTrack(trip) ? (
        <span className="mb-4 grid size-11 place-items-center rounded-full bg-success-soft text-success">
          <Check className="size-6" strokeWidth={2.5} aria-hidden />
        </span>
      ) : null}
      <h1 className="text-display font-semibold">{headline}</h1>
      <p className="mt-2 max-w-2xl text-body text-muted-foreground">{body}</p>
      {children}
      {action || !trip.inCheckout ? (
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          {action ? (
            <Button asChild size="lg">
              {action.external ? (
                <a href={action.href} target="_blank" rel="noopener noreferrer">
                  {action.label}
                </a>
              ) : action.href.startsWith("#") ? (
                <a href={action.href}>{action.label}</a>
              ) : (
                <Link href={action.href}>{action.label}</Link>
              )}
            </Button>
          ) : null}
          {trip.inCheckout ? null : (
            <Button asChild variant={action ? "link" : "secondary"}>
              <Link href={messagesHref}>Message the team</Link>
            </Button>
          )}
        </div>
      ) : null}
    </header>
  );
}

const MARKER: Record<TimelineStep["state"], string> = {
  done: "bg-foreground text-background",
  current: "border-2 border-foreground",
  late: "border-2 border-destructive",
  next: "border border-border-strong",
};

const STATE_WORDS: Record<TimelineStep["state"], string> = {
  done: "Done",
  current: "Next up",
  late: "Late",
  next: "Later",
};

/** What happens next, step by step. Nothing on a closed or completed trip, or one still in checkout. */
export function TripNextSteps({
  trip,
  now,
  className,
}: {
  trip: MyTripVM;
  now: Date;
  /** Layout only. */
  className?: string;
}) {
  const steps = guestTimeline(trip, now);
  if (steps.length === 0) return null;

  return (
    <section aria-labelledby="trip-next" className={className}>
      <h2 id="trip-next" className="text-lead font-semibold">
        What happens next
      </h2>
      <ol className="mt-4 flex flex-col gap-3">
        {steps.map((step) => (
          <li
            key={step.label}
            aria-current={step.state === "current" ? "step" : undefined}
            className="flex gap-3"
          >
            <span
              aria-hidden
              className={cn(
                "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
                MARKER[step.state]
              )}
            >
              {step.state === "done" ? <Check className="size-3" strokeWidth={2.5} /> : null}
            </span>
            <div className="min-w-0">
              <p className="text-body">
                {step.label}
                <span className="sr-only"> ({STATE_WORDS[step.state]})</span>
              </p>
              {step.detail ? (
                <p className="text-meta text-muted-foreground">{step.detail}</p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
