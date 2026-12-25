"use client";

import Link from "next/link";
import { Loader2 } from "lucide-react";

import { Button } from "@/shared/components/ui/button";
import { formatCents } from "@/shared/money/cents";
import type { TripBar } from "./guest-status";
import { useStartCheckout } from "./useStartCheckout";

/**
 * The trip page's bar along the bottom of a phone (tripBar says what it
 * holds): the amount and Pay now, else the start with Messages and
 * Directions, else Book again. Pay now opens checkout itself when there's
 * one option, the email is verified and the terms are agreed; otherwise it
 * goes to the price card.
 * Its note is grey: the status says when something is overdue. A checkout
 * that fails to start is an error, so that one is said in red.
 */
export function TripActionBar({ tripId, bar }: { tripId: string; bar: TripBar }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 lg:hidden">
      <div className="mx-auto flex max-w-[1120px] items-center justify-between gap-3">
        {bar.kind === "pay" ? (
          <PayNow tripId={tripId} bar={bar} />
        ) : bar.kind === "upcoming" ? (
          <>
            <Words main={bar.when ?? "Date to be confirmed"} note={bar.countdown} />
            <div className="flex shrink-0 gap-2">
              <Button asChild variant="secondary">
                <Link href={bar.messagesHref}>Messages</Link>
              </Button>
              {bar.directionsHref ? (
                <Button asChild variant="secondary">
                  <a href={bar.directionsHref} target="_blank" rel="noopener noreferrer">
                    Directions
                  </a>
                </Button>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <Words main="Thanks for sailing" note={null} />
            <Button asChild>
              <Link href={bar.bookHref}>Book again</Link>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function PayNow({ tripId, bar }: { tripId: string; bar: Extract<TripBar, { kind: "pay" }> }) {
  const { start, busy, error } = useStartCheckout(tripId, true);
  return (
    <>
      <Words main={formatCents(bar.amountCents)} note={bar.note} error={error} />
      {bar.option && !error ? (
        <Button
          type="button"
          size="lg"
          disabled={busy}
          onClick={() => bar.option && start(bar.option, bar.amountCents)}
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          Pay now
        </Button>
      ) : (
        <Button asChild size="lg">
          <a href="#pay">Pay now</a>
        </Button>
      )}
    </>
  );
}

function Words({
  main,
  note,
  error = null,
}: {
  main: string;
  note: string | null;
  error?: string | null;
}) {
  return (
    <div className="min-w-0">
      {/* Two lines when the buttons leave no room for one: the time and its zone are never cut. */}
      <p className="line-clamp-2 text-body font-semibold tabular-nums">{main}</p>
      {error ? (
        <p role="alert" className="line-clamp-3 text-meta text-destructive">
          {error}
        </p>
      ) : note ? (
        <p className="truncate text-meta text-muted-foreground">{note}</p>
      ) : null}
    </div>
  );
}
