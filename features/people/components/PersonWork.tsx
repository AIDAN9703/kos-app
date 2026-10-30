import Link from "next/link";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { TripRef } from "@/features/trips/components/shared/TripRef";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { GlassPanel } from "@/shared/admin/components/glass";
import type { PersonPageVM } from "../people.types";
import { TripRows } from "./PersonTrips";

/**
 * Staff (PORTALS 9.7): the open trips assigned to them, less their own trips
 * (those are in Trips). Shown only when there are some; "All N" opens the
 * Trips board on everything assigned to them.
 */
export function AssignedToThem({
  assigned,
  userId,
  now,
}: {
  assigned: NonNullable<PersonPageVM["assigned"]>;
  userId: string;
  now: Date;
}) {
  if (assigned.rows.length === 0) return null;
  return (
    <GlassPanel
      title="Assigned to them"
      aside={
        <Link
          href={`/admin/trips?staff=${userId}`}
          className="text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          All {assigned.total}
        </Link>
      }
    >
      <TripRows trips={assigned.rows} now={now} showGuest />
    </GlassPanel>
  );
}

/**
 * Captains and crew (PORTALS 9.7): the trips they're on in the next 30 days.
 * Hidden with none: a panel with nothing to say isn't shown.
 */
export function NextThirtyDays({ work }: { work: NonNullable<PersonPageVM["crewWork"]> }) {
  if (work.trips.length === 0) return null;
  return (
    <GlassPanel title="Next 30 days">
      <ul className="-mx-2">
        {work.trips.map((t) => (
          <li key={`${t.tripId}-${t.startsAt.getTime()}`}>
            <Link
              href={`/admin/trips/${t.tripId}`}
              className="flex items-center justify-between gap-4 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset"
            >
              <div className="min-w-0">
                <p className="flex min-w-0 items-center gap-1.5 text-sm text-foreground">
                  <TripRef tripRef={t.tripRef} />
                  <span className="truncate">· {t.boatName}</span>
                  {t.as === "crew" ? (
                    <span className="shrink-0 text-muted-foreground">· as crew</span>
                  ) : null}
                </p>
                <p className="mt-1 truncate text-[13px] text-muted-foreground">
                  {formatBoatWhen(t.startsAt, t.endsAt, t.timezone, { tight: true })}
                </p>
              </div>
              <StageBadge stage={t.stage} className="shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}
