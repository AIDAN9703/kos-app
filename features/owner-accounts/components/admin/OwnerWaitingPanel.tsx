"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import type { OwnerWaitingRow } from "@/features/people/people.types";
import { AnswerForOwnerDialog } from "@/features/trips/components/AnswerForOwnerDialog";
import {
  TripRunnerProvider,
  useTripRunner,
} from "@/features/trips/components/trip-page/TripRunner";
import { askOwnerAgainAction } from "@/features/trips/trip.actions";
import { formatBoatWhen, STAGE_LABELS } from "@/features/trips/trip-presentation";
import { GlassPanel } from "@/shared/admin/components/glass";
import { awayZone } from "@/shared/domain/zone";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";

const detailOf = (row: OwnerWaitingRow) =>
  `${row.tripRef} · ${row.boatName} · ${formatBoatWhen(row.startsAt, row.endsAt, row.timezone, { tight: true, zone: awayZone(row.startsAt, row.timezone) !== null })}`;

/** Ask again (7.2.4): a fresh link to the owner; the old one stops working. */
function AskAgain({ row }: { row: OwnerWaitingRow }) {
  const run = useTripRunner();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="glass"
      size="pill"
      className="relative z-10"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await run(() => askOwnerAgainAction(row.tripId, { tripBoatId: row.tripBoatId }));
        setBusy(false);
      }}
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : null}
      Ask again
    </Button>
  );
}

/**
 * Waiting on them (PORTALS 9.7): the owner's boats still owing an answer
 * (ownerJob), soonest first, each with where it stands ("answer by Fri 2:15
 * PM", "No answer by 6:00 PM"). Each row opens its trip; Ask again sends a
 * fresh link, and the gold button is Answer for the owner, named as Needs
 * you names them ("Answer for Harbor Line", "Answer for KOS fleet").
 */
export function OwnerWaitingPanel({
  ownerName,
  isHouse,
  rows,
}: {
  ownerName: string;
  isHouse: boolean;
  rows: OwnerWaitingRow[];
}) {
  const [answering, setAnswering] = useState<OwnerWaitingRow | null>(null);
  const ownerLabel = ownerShortName(ownerName, isHouse);

  return (
    <TripRunnerProvider>
      <GlassPanel title="Waiting on them" flush>
        <ul className="divide-y divide-glass-border border-t border-glass-border">
          {rows.map((row) => (
            <li
              key={row.tripBoatId}
              className="relative flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors hover:bg-glass-inset"
            >
              <Link
                href={`/admin/trips/${row.tripId}`}
                className="min-w-0 flex-1 basis-64 after:absolute after:inset-0"
              >
                <span className="block truncate text-sm font-semibold text-foreground">
                  {detailOf(row)}
                </span>
                <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                  {[
                    `${row.guestCount} ${row.guestCount === 1 ? "guest" : "guests"}`,
                    row.occasion,
                    STAGE_LABELS[row.stage],
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span
                  className={cn(
                    "mt-0.5 block truncate text-[13px]",
                    row.late ? "font-semibold text-warning" : "text-foreground"
                  )}
                >
                  {row.status}
                </span>
              </Link>
              {row.canAskAgain ? <AskAgain row={row} /> : null}
              <Button
                size="pill"
                className="relative z-10"
                aria-haspopup="dialog"
                onClick={() => setAnswering(row)}
              >
                Answer for {ownerLabel}
              </Button>
            </li>
          ))}
        </ul>
      </GlassPanel>
      {answering ? (
        <AnswerForOwnerDialog
          key={answering.tripBoatId}
          target={{
            tripId: answering.tripId,
            tripBoatId: answering.tripBoatId,
            stage: answering.stage,
            ownerLabel,
            fleet: answering.fleet,
            detail: detailOf(answering),
          }}
          open
          onOpenChange={(open) => !open && setAnswering(null)}
        />
      ) : null}
    </TripRunnerProvider>
  );
}
