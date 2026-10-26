"use client";

import Link from "next/link";
import { useState } from "react";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import type { OwnerWaitingRow } from "@/features/people/people.types";
import { AnswerForOwnerDialog } from "@/features/trips/components/AnswerForOwnerDialog";
import { TripRunnerProvider } from "@/features/trips/components/trip-page/TripRunner";
import { formatBoatWhen, STAGE_LABELS } from "@/features/trips/trip-presentation";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

const detailOf = (row: OwnerWaitingRow) =>
  `${row.tripRef} · ${row.boatName} · ${formatBoatWhen(row.startsAt, row.endsAt, row.timezone)}`;

/**
 * Waiting on them (PORTALS 9.7): the owner's boats whose missing OK Needs
 * you asks about (the same rule: ownerOkDue), soonest first. Each row opens
 * its trip; the gold button is Needs you's Answer for the owner, with the
 * owner named the same way ("Answer for Harbor Line", "Answer for KOS fleet").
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
      <GlassPanel title="Waiting on them">
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <li
              key={row.tripBoatId}
              className="relative flex flex-wrap items-center gap-3 rounded-2xl bg-glass-inset px-4 py-3 ring-1 ring-inset ring-glass-border"
            >
              <Link href={`/admin/trips/${row.tripId}`} className="min-w-0 flex-1 basis-64 after:absolute after:inset-0">
                <span className="block truncate text-sm font-semibold text-foreground">{detailOf(row)}</span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {[
                    `${row.guestCount} ${row.guestCount === 1 ? "guest" : "guests"}`,
                    row.occasion,
                    STAGE_LABELS[row.stage],
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </Link>
              <Button
                className="relative z-10 h-10 rounded-full px-5 font-semibold"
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
            detail: detailOf(answering),
          }}
          open
          onOpenChange={(open) => !open && setAnswering(null)}
        />
      ) : null}
    </TripRunnerProvider>
  );
}
