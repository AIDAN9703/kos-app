import Link from "next/link";
import { Check } from "lucide-react";

import type { MyTripVM } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { guestStatus, guestTimeline, primaryAction, type TimelineStep } from "./guest-status";

/**
 * Where the trip stands, first on the page and with no box: a headline and
 * one sentence (the hero carries the status tag), the one next action (pay,
 * directions on the day, or book again) and Message the team, then what
 * happens next, step by step.
 */
export function TripStatusCard({
  trip,
  now,
  messagesHref,
  className,
}: {
  trip: MyTripVM;
  now: Date;
  messagesHref: string;
  /** Layout only. */
  className?: string;
}) {
  const { headline, body } = guestStatus(trip, now);
  const action = primaryAction(trip, now);
  const steps = guestTimeline(trip, now);

  return (
    <section aria-labelledby="trip-status" className={className}>
      <h2 id="trip-status" className="text-heading font-semibold">
        {headline}
      </h2>
      <p className="mt-2 text-body text-muted-foreground">{body}</p>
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
            <Button asChild variant="link">
              <Link href={messagesHref}>Message the team</Link>
            </Button>
          )}
        </div>
      ) : null}
      {steps.length > 0 ? (
        <>
          <h3 className="mt-8 text-meta font-semibold text-muted-foreground">What happens next</h3>
          <Timeline steps={steps} />
        </>
      ) : null}
    </section>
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

function Timeline({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol className="mt-3 flex flex-col gap-3">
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
            {step.detail ? <p className="text-meta text-muted-foreground">{step.detail}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
