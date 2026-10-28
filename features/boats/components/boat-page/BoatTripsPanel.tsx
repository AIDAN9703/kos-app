import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import type { BoardRow } from "@/features/trips/board.types";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { PAYMENT_STATUS_LABELS } from "@/features/trips/trip-presentation";
import { GlassPanel } from "@/shared/admin/components/glass";

/**
 * Trips (PORTALS 9.8): the boat's next open trips, each opening its trip
 * page, and All trips: the Trips list filtered by this boat.
 */
export function BoatTripsPanel({
  boatId,
  boatName,
  trips,
  total,
}: {
  boatId: string;
  boatName: string;
  trips: BoardRow[];
  total: number;
}) {
  return (
    <GlassPanel
      title="Trips"
      aside={
        <Link
          href={`/admin/trips?boat=${boatId}`}
          className="text-xs font-semibold text-foreground underline-offset-4 hover:underline"
        >
          All trips{total > trips.length ? ` · ${total}` : ""}
        </Link>
      }
    >
      {trips.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">Nothing coming up.</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {trips.map((t) => {
            // This boat's own times on a trip with more than one boat.
            const place = t.boats.find((b) => b.name === boatName) ?? t.boats[0];
            return (
              <li key={t.tripId}>
                <Link
                  href={`/admin/trips/${t.tripId}`}
                  className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-glass-inset"
                >
                  <span className="flex w-20 shrink-0 flex-col text-[13px] leading-snug">
                    {place ? (
                      <>
                        <span className="font-semibold text-foreground">
                          {formatInTimeZone(place.startsAt, t.timezone, "EEE MMM d")}
                        </span>
                        <span className="text-muted-foreground">
                          {formatInTimeZone(place.startsAt, t.timezone, "h:mm a")}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">No time</span>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col leading-snug">
                    <span className="truncate text-sm font-medium text-foreground">
                      {t.customerName}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {t.tripRef} · {PAYMENT_STATUS_LABELS[t.paymentStatus]}
                    </span>
                  </span>
                  <StageBadge stage={t.stage} className="ml-auto shrink-0" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </GlassPanel>
  );
}
