import Link from "next/link";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import type { PersonPageVM } from "../people.types";
import { longDate } from "./people-presentation";
import { TripRows } from "./PersonTrips";

/**
 * Their work (PORTALS 9.7): for staff, the open trips assigned to them; for
 * captains and crew, the next 30 days and the captain's license.
 */
export function PersonWork({ person, now }: { person: PersonPageVM; now: Date }) {
  const { assigned, crewWork } = person;
  return (
    <>
      {assigned ? (
        <GlassPanel
          title="Assigned to them"
          aside={
            assigned.total > assigned.rows.length ? (
              <Link
                href={`/admin/trips?staff=${person.account?.id ?? ""}`}
                className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                All {assigned.total}
              </Link>
            ) : assigned.total > 0 ? (
              <span className="text-xs tabular-nums text-muted-foreground">{assigned.total}</span>
            ) : null
          }
        >
          {assigned.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open trips assigned to them.</p>
          ) : (
            <TripRows trips={assigned.rows} showGuest />
          )}
        </GlassPanel>
      ) : null}
      {crewWork ? (
        <GlassPanel title="Next 30 days">
          {crewWork.license ? (
            <p className="text-sm text-muted-foreground">
              {crewWork.license.type || (crewWork.license.uscg ? "USCG license" : "License")}
              {crewWork.license.expiresAt ? (
                <>
                  {" · expires "}
                  <span
                    className={cn(
                      crewWork.license.expiresAt.getTime() - now.getTime() < 60 * 86_400_000
                        ? "font-medium text-warning"
                        : "text-foreground"
                    )}
                  >
                    {longDate(crewWork.license.expiresAt)}
                  </span>
                </>
              ) : (
                " · no expiry on file"
              )}
            </p>
          ) : null}
          {crewWork.trips.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not on a trip in the next 30 days.</p>
          ) : (
            <ul className="-mx-2">
              {crewWork.trips.map((t) => (
                <li key={`${t.tripId}-${t.startsAt.getTime()}`}>
                  <Link
                    href={`/admin/trips/${t.tripId}`}
                    className="flex items-center justify-between gap-4 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm text-foreground">
                        <span className="tabular-nums text-muted-foreground">{t.tripRef}</span> · {t.boatName}
                        {t.as === "crew" ? <span className="text-muted-foreground"> · crew</span> : null}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatBoatWhen(t.startsAt, t.endsAt, t.timezone)}
                      </p>
                    </div>
                    <StageBadge stage={t.stage} className="shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>
      ) : null}
    </>
  );
}
