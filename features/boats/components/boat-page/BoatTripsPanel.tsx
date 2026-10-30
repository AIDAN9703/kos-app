import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import type { BoardRow } from "@/features/trips/board.types";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { PAYMENT_STATUS_LABELS } from "@/features/trips/trip-presentation";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";

/** "Wed, Oct 28", with the year only when it isn't this year's (on the trip's clock). */
function dayLabel(at: Date, timezone: string, now: Date): string {
  const sameYear =
    formatInTimeZone(at, timezone, "yyyy") === formatInTimeZone(now, timezone, "yyyy");
  return formatInTimeZone(at, timezone, sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

/**
 * Trips (PORTALS 9.8): the boat's next open trips, each opening its trip
 * page, and All trips: the Trips list filtered by this boat (with how many
 * there are when more are coming than it shows).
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
  const now = new Date();
  return (
    <GlassPanel
      title="Trips"
      aside={
        <Link
          href={`/admin/trips?boat=${boatId}`}
          className="text-[13px] text-muted-foreground transition-colors hover:text-foreground"
        >
          {total > trips.length ? `All ${total} coming up` : "All trips"}
        </Link>
      }
    >
      {trips.length === 0 ? (
        <EmptyLine>Nothing coming up.</EmptyLine>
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
                  <span className="flex w-24 shrink-0 flex-col text-[13px] leading-snug">
                    {place ? (
                      <>
                        <span className="font-semibold text-foreground">
                          {dayLabel(place.startsAt, t.timezone, now)}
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
