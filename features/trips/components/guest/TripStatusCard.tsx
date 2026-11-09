import Link from "next/link";

import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { TripStatusBadge } from "@/features/profile/components/trips/TripStatusBadge";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { guestStatus, guestTimeline, primaryAction, type TimelineStep } from "./guest-status";

/**
 * Where the trip stands: the chip, a headline and one sentence, the next
 * action (pay, directions on the day, or book again) and Message the team;
 * beside it, what happens next, step by step.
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
  className?: string;
}) {
  const { headline, body } = guestStatus(trip, now);
  const action = primaryAction(trip, now);
  const steps = guestTimeline(trip, now);

  return (
    <ProfileCard className={className}>
      <div className={cn("grid gap-5", steps.length > 0 && "md:grid-cols-[minmax(0,1fr)_280px]")}>
        <div>
          <TripStatusBadge trip={trip} />
          <h2 className="mt-3 text-xl font-semibold tracking-tight text-primary">{headline}</h2>
          <p className="mt-1.5 text-[15px] leading-6 text-slate-600">{body}</p>
          {action || !trip.inCheckout ? (
            <div className="mt-5 flex flex-wrap gap-3">
              {action ? (
                <Button asChild size="pill">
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
                <Button asChild variant="soft" size="pill">
                  <Link href={messagesHref}>Message the team</Link>
                </Button>
              )}
            </div>
          ) : null}
        </div>
        {steps.length > 0 ? (
          <div className="border-t border-slate-200/80 pt-5 md:border-l md:border-t-0 md:pl-6 md:pt-0">
            <h3 className="text-[13px] font-semibold text-slate-500">What happens next</h3>
            <Timeline steps={steps} />
          </div>
        ) : null}
      </div>
    </ProfileCard>
  );
}

const DOT: Record<TimelineStep["state"], string> = {
  done: "bg-primary",
  current: "bg-white ring-2 ring-gold",
  late: "bg-destructive",
  next: "bg-white ring-1 ring-slate-300",
};

const STATE_WORDS: Record<TimelineStep["state"], string> = {
  done: "Done",
  current: "Next up",
  late: "Late",
  next: "Later",
};

function Timeline({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol className="mt-4 space-y-4">
      {steps.map((step, i) => (
        <li
          key={step.label}
          aria-current={step.state === "current" ? "step" : undefined}
          className="relative flex gap-3"
        >
          {i < steps.length - 1 ? (
            <span aria-hidden className="absolute -bottom-7 left-[5px] top-3 w-0.5 bg-slate-200" />
          ) : null}
          <span
            aria-hidden
            className={cn("relative mt-1.5 size-3 shrink-0 rounded-full", DOT[step.state])}
          />
          <div className="min-w-0">
            <p className="text-[15px] font-semibold leading-6 text-primary">
              {step.label}
              <span className="sr-only"> ({STATE_WORDS[step.state]})</span>
            </p>
            {step.detail ? (
              <p
                className={cn(
                  "text-[13px] text-slate-500",
                  step.state === "late" && "font-semibold text-destructive"
                )}
              >
                {step.detail}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
