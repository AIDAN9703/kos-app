"use client";

import Link from "next/link";
import { Loader2 } from "lucide-react";

import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import type { TripBar } from "./guest-status";
import { useStartCheckout } from "./useStartCheckout";

/**
 * The trip page's bar along the bottom of a phone (tripBar says what it
 * holds): the amount and Pay now, else the start with Messages and
 * Directions, else Book again. Pay now opens checkout itself when there's
 * one option and the email is verified; otherwise it goes to the price card.
 */
export function TripActionBar({ tripId, bar }: { tripId: string; bar: TripBar }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3">
        {bar.kind === "pay" ? (
          <PayNow tripId={tripId} bar={bar} />
        ) : bar.kind === "upcoming" ? (
          <>
            <Words main={bar.when ?? "Date to be confirmed"} note={bar.countdown} />
            <div className="flex shrink-0 gap-2">
              <Button asChild variant="soft" size="pill" className="px-4">
                <Link href={bar.messagesHref}>Messages</Link>
              </Button>
              {bar.directionsHref ? (
                <Button asChild variant="soft" size="pill" className="px-4">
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
            <Button asChild size="pill" className="shrink-0">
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
      <Words
        main={formatCents(bar.amountCents)}
        note={error ?? bar.note}
        late={bar.late || error !== null}
      />
      {bar.option && !error ? (
        <Button
          type="button"
          size="pill"
          className="shrink-0"
          disabled={busy}
          onClick={() => bar.option && start(bar.option)}
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          Pay now
        </Button>
      ) : (
        <Button asChild size="pill" className="shrink-0">
          <a href="#pay">Pay now</a>
        </Button>
      )}
    </>
  );
}

function Words({
  main,
  note,
  late = false,
}: {
  main: string;
  note: string | null;
  late?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[15px] font-semibold text-primary tabular-nums">{main}</p>
      {note ? (
        <p
          className={cn(
            "truncate text-[13px]",
            late ? "font-semibold text-destructive" : "text-slate-500"
          )}
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}
