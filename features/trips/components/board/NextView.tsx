"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { AssignCaptainDialog, NudgeDialog } from "@/features/admin/dashboard/needs-you-dialogs";
import type { Party } from "@/features/pipeline/domain/next-move";
import type { NextCell } from "@/features/pipeline/pipeline.types";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { sendBalanceLinkAction, sendQuoteAction } from "../../trip.actions";
import { AnswerForOwnerDialog } from "../AnswerForOwnerDialog";
import { useTripRunner } from "../trip-page/TripRunner";

/**
 * The Next cell of a Trips row (the Leads table and the trips table): a gold
 * verb that does its job in place (a dialog, a send) or opens where the job
 * is, a countdown chip, Ready, or nothing. Inside a TripRunnerProvider.
 */

/** Countdown chips: Owner pink, Guest sky; a broker waiting on an admin, amber. */
const PARTY_CHIP: Record<Party, string> = {
  owner: "bg-pink-400/15 text-pink-300 ring-pink-400/30",
  guest: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
  us: "bg-warning/15 text-warning ring-warning/30",
};

/**
 * Under a chip or an emblem, the canvas: their tint then sits on the same dark
 * whatever the row's stage wash, so their words and icons keep their contrast.
 */
export function OnCanvas({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-full shrink-0 rounded-full bg-background",
        className
      )}
    >
      {children}
    </span>
  );
}

function Chip({ className, children }: { className: string; children: ReactNode }) {
  return (
    <OnCanvas>
      <span
        className={cn(
          "inline-flex h-7 max-w-full items-center truncate whitespace-nowrap rounded-full px-3 text-xs font-semibold ring-1 ring-inset",
          className
        )}
      >
        {children}
      </span>
    </OnCanvas>
  );
}

/** A row's gold next step: the panel row's pill (one gold per row, its next step). */
const GOLD = "max-w-full";

/** The Next cell: a gold verb (in place, or a page), a countdown chip, Ready, or nothing. */
export function NextView({
  next,
  wide,
  hideNoneLabel,
}: {
  next: NextCell;
  /** Full width (the phone card). */
  wide?: boolean;
  /** "—" for nothing, even with a label: the trips table's stage chip already says Lost or Cancelled. */
  hideNoneLabel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const width = wide ? "w-full" : undefined;
  switch (next.kind) {
    case "none":
      return (
        <span className="text-sm text-muted-foreground">
          {(hideNoneLabel ? null : next.label) ?? "—"}
        </span>
      );
    case "ready":
      return <Chip className="bg-success/15 text-success ring-success/30">{next.label}</Chip>;
    case "chip":
      return <Chip className={PARTY_CHIP[next.party]}>{next.label}</Chip>;
    case "link":
      return (
        <Button asChild size="pill-sm" className={cn(GOLD, width)}>
          <Link href={next.href} onClick={(e) => e.stopPropagation()}>
            <span className="truncate">{next.label}</span>
          </Link>
        </Button>
      );
    case "send":
      return <SendNow next={next} wide={wide} />;
    case "answer":
    case "captain":
    case "nudge":
      return (
        <span onClick={(e) => e.stopPropagation()} className={cn("inline-flex max-w-full", width)}>
          <Button
            type="button"
            size="pill-sm"
            aria-haspopup="dialog"
            className={cn(GOLD, width)}
            onClick={() => setOpen(true)}
          >
            <span className="truncate">{next.label}</span>
          </Button>
          {next.kind === "answer" ? (
            // The dialogs run through the trip runner, which refreshes the page.
            <AnswerForOwnerDialog target={next.target} open={open} onOpenChange={setOpen} />
          ) : next.kind === "nudge" ? (
            <NudgeDialog
              action={next.action}
              open={open}
              onOpenChange={setOpen}
              onDone={() => undefined}
            />
          ) : (
            <AssignCaptainDialog
              action={{
                do: "assign-captain",
                label: next.label,
                tripId: next.tripId,
                tripBoatId: next.tripBoatId,
                boatName: next.boatName,
              }}
              open={open}
              onOpenChange={setOpen}
              onDone={() => undefined}
            />
          )}
        </span>
      );
  }
}

/**
 * Send the quote (again) or the balance link, at once, as the trip page's
 * gold button does: by email, and by text when the guest agreed. A quote's
 * warnings (a boat outside its hours) are asked about first.
 */
function SendNow({ next, wide }: { next: Extract<NextCell, { kind: "send" }>; wide?: boolean }) {
  const run = useTripRunner();
  const [busy, setBusy] = useState(false);
  const channels = { email: next.email, sms: next.sms };
  async function send() {
    setBusy(true);
    await (next.send === "quote"
      ? run((ack) =>
          sendQuoteAction({ tripId: next.tripId, ...channels, acknowledgeWarnings: ack })
        )
      : run(() => sendBalanceLinkAction({ tripId: next.tripId, ...channels })));
    setBusy(false);
  }
  return (
    <span
      onClick={(e) => e.stopPropagation()}
      className={cn("inline-flex max-w-full", wide && "w-full")}
    >
      <Button
        type="button"
        size="pill-sm"
        className={cn(GOLD, wide && "w-full")}
        disabled={busy}
        onClick={() => void send()}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : null}
        <span className="truncate">{next.label}</span>
      </Button>
    </span>
  );
}
