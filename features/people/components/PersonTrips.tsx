import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { InquiryStatusChip } from "@/features/inquiries/components/InquiryStatusChip";
import type { BoardRow } from "@/features/trips/board.types";
import { BoatTimes } from "@/features/trips/components/shared/BoatTimes";
import { Money } from "@/features/trips/components/shared/Money";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { TripRef } from "@/features/trips/components/shared/TripRef";
import { CHANNEL_LABELS } from "@/features/trips/trip-presentation";
import { GlassPanel } from "@/shared/admin/components/glass";
import type { Channel } from "@/shared/domain/values";
import type { PersonLeadRow } from "../people.types";
import { shortDate } from "./people-presentation";

function Count({ shown, total }: { shown: number; total: number }) {
  if (total === 0) return null;
  return (
    <span className="text-xs tabular-nums text-muted-foreground">
      {total > shown ? `${shown} of ${total}` : total}
    </span>
  );
}

/** Trips as rows that open the trip page; `showGuest` for trips someone works, not theirs. */
export function TripRows({ trips, showGuest = false }: { trips: BoardRow[]; showGuest?: boolean }) {
  return (
    <ul className="-mx-2">
      {trips.map((t) => (
        <li key={t.tripId}>
          <Link
            href={`/admin/trips/${t.tripId}`}
            className="flex items-start justify-between gap-4 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <TripRef tripRef={t.tripRef} className="text-sm text-foreground" />
                {showGuest ? (
                  <span className="truncate text-sm text-foreground">· {t.customerName}</span>
                ) : null}
                <StageBadge stage={t.stage} />
              </div>
              {/* On a phone the date wraps under a long boat name rather than being cut off. */}
              <p className="mt-1 flex flex-wrap gap-x-1 text-xs text-muted-foreground">
                {t.boats[0] ? (
                  <>
                    <span className="min-w-0 truncate">
                      {t.boats[0].name}
                      {t.boats.length > 1 ? ` +${t.boats.length - 1}` : ""} ·
                    </span>
                    <BoatTimes
                      startsAt={t.boats[0].startsAt}
                      endsAt={t.boats[0].endsAt}
                      timezone={t.timezone}
                      showYear
                      className="whitespace-nowrap"
                    />
                  </>
                ) : (
                  "No boat"
                )}
              </p>
            </div>
            <Money
              cents={t.totalCents > 0 ? t.totalCents : null}
              className="shrink-0 text-sm font-semibold"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Their trips and leads as the guest (PORTALS 9.7: "Trips and leads"), each opening its page. */
export function PersonTrips({
  trips,
  tripsTotal,
  leads,
  now,
}: {
  trips: BoardRow[];
  tripsTotal: number;
  leads: PersonLeadRow[];
  now: Date;
}) {
  return (
    <>
      <GlassPanel title="Trips" aside={<Count shown={trips.length} total={tripsTotal} />}>
        {trips.length === 0 ? (
          <p className="text-sm text-muted-foreground">No trips yet.</p>
        ) : (
          <TripRows trips={trips} />
        )}
      </GlassPanel>
      {leads.length > 0 ? (
        <GlassPanel title="Leads" aside={<Count shown={leads.length} total={leads.length} />}>
          <ul className="-mx-2">
            {leads.map((l) => (
              <li key={l.id}>
                <Link
                  href={`/admin/trips/leads/${l.id}`}
                  className="flex items-center justify-between gap-4 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset"
                >
                  <div className="min-w-0">
                    <p className="line-clamp-1 text-sm text-foreground">
                      {l.message?.trim() || l.boatName || "No message"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[
                        CHANNEL_LABELS[l.channel as Channel] ?? l.channel,
                        shortDate(l.createdAt, now),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <span className="flex shrink-0 items-center gap-2">
                    <InquiryStatusChip status={l.status} />
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </GlassPanel>
      ) : null}
    </>
  );
}
