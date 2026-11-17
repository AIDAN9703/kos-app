import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import type { BoardRow } from "@/features/trips/board.types";
import { BoatTimes } from "@/features/trips/components/shared/BoatTimes";
import { Money } from "@/features/trips/components/shared/Money";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { TripRef } from "@/features/trips/components/shared/TripRef";
import { CHANNEL_LABELS, formatBoatWhen } from "@/features/trips/trip-presentation";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { Badge } from "@/shared/components/ui/badge";
import { teamToday } from "@/shared/domain/local-time";
import type { Channel } from "@/shared/domain/values";
import { localDayWords } from "@/shared/domain/when-words";
import { cn } from "@/shared/lib/utils/general-utils";
import type { PersonPageVM } from "../people.types";
import type { PersonLead } from "../queries/people.reads";
import { dayWords } from "./people-presentation";

/** A row of these lists, a link that opens its record; each adds how its two sides line up. */
const ROW =
  "flex justify-between gap-4 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset";

/**
 * A panel's count on the right of its title or pills, muted: "All 4" when it opens
 * the whole list (as the boat page's "All trips" does), else "3", or "50 of
 * 120" when the list stops short.
 */
export function PanelCount({
  shown,
  total,
  href,
}: {
  shown: number;
  total: number;
  /** The whole list, as the other panels' asides open it ("All 4"). */
  href?: string | null;
}) {
  if (total === 0) return null;
  const className = "text-[13px] tabular-nums text-muted-foreground";
  if (href) {
    return (
      <Link href={href} className={`${className} transition-colors hover:text-foreground`}>
        All {total}
      </Link>
    );
  }
  return <span className={className}>{total > shown ? `${shown} of ${total}` : total}</span>;
}

/**
 * Trips as rows that open the trip page; `showGuest` for trips someone works,
 * not theirs (the person page's Assigned pill: the open trips assigned to
 * staff, less their own, which are in Trips). The year shows only on a trip
 * in another year. A lost or cancelled trip's amount is muted: it isn't money
 * anyone owes.
 */
export function TripRows({
  trips,
  now,
  showGuest = false,
}: {
  trips: BoardRow[];
  now: Date;
  showGuest?: boolean;
}) {
  const thisYear = teamToday(now).slice(0, 4);
  return (
    <ul className="-mx-2">
      {trips.map((t) => {
        const boat = t.boats[0];
        const closed = t.stage === "LOST" || t.stage === "CANCELLED";
        return (
          <li key={t.tripId}>
            <Link href={`/admin/trips/${t.tripId}`} className={cn(ROW, "items-start")}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <TripRef tripRef={t.tripRef} className="text-sm text-foreground" />
                  {showGuest ? (
                    <span className="truncate text-sm text-foreground">· {t.customerName}</span>
                  ) : null}
                  <StageBadge stage={t.stage} />
                </div>
                {/* On a phone the date wraps under a long boat name rather than being cut off. */}
                <p className="mt-1 flex flex-wrap gap-x-1 text-[13px] text-muted-foreground">
                  {boat ? (
                    <>
                      <span className="min-w-0 truncate">
                        {boat.name}
                        {t.boats.length > 1 ? ` +${t.boats.length - 1}` : ""} ·
                      </span>
                      <BoatTimes
                        startsAt={boat.startsAt}
                        endsAt={boat.endsAt}
                        timezone={t.timezone}
                        showYear={formatInTimeZone(boat.startsAt, t.timezone, "yyyy") !== thisYear}
                        className="whitespace-nowrap"
                      />
                    </>
                  ) : (
                    "No boat yet"
                  )}
                </p>
              </div>
              <Money
                cents={t.totalCents > 0 ? t.totalCents : null}
                className={cn(
                  "shrink-0 text-sm",
                  closed ? "text-muted-foreground" : "font-semibold text-foreground"
                )}
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** A lead that hasn't become a trip, as a row of their Trips: what they asked about, where, and when. */
function LeadRow({ lead, now }: { lead: PersonLead; now: Date }) {
  const open = lead.status !== "CLOSED";
  const message = lead.message?.trim() || null;
  return (
    <li>
      <Link href={`/admin/trips/leads/${lead.id}`} className={cn(ROW, "items-start")}>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <Badge>{open ? "Lead" : "Closed lead"}</Badge>
            <span className="truncate text-sm font-medium text-foreground">
              {lead.boatName ?? "No boat picked"}
            </span>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {[
              CHANNEL_LABELS[lead.channel as Channel] ?? lead.channel,
              lead.preferredDate ? `for ${localDayWords(lead.preferredDate, now)}` : null,
              `asked ${dayWords(lead.createdAt, now)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {message ? (
            <p className="mt-0.5 line-clamp-1 text-[13px] text-foreground/80">“{message}”</p>
          ) : null}
        </div>
      </Link>
    </li>
  );
}

/**
 * Their trips as the guest (PORTALS 9.7), newest first, each opening its
 * page: the person page's Trips pill, with PanelCount as its aside. A lead
 * that hasn't become a trip is a row here too, on top while it's open (it
 * waits on staff), closed ones last; a converted lead is its trip, listed
 * already.
 */
export function PersonTripsList({
  trips,
  leads,
  now,
  emptyText = "No trips yet.",
}: {
  trips: BoardRow[];
  leads: PersonLead[];
  now: Date;
  emptyText?: string;
}) {
  const open = leads.filter((l) => l.status !== "CLOSED");
  const closed = leads.filter((l) => l.status === "CLOSED");
  if (trips.length + leads.length === 0) return <EmptyLine>{emptyText}</EmptyLine>;
  return (
    <div className="flex flex-col">
      {open.length > 0 ? (
        <ul className="-mx-2">
          {open.map((l) => (
            <LeadRow key={l.id} lead={l} now={now} />
          ))}
        </ul>
      ) : null}
      {trips.length > 0 ? <TripRows trips={trips} now={now} /> : null}
      {closed.length > 0 ? (
        <ul className="-mx-2">
          {closed.map((l) => (
            <LeadRow key={l.id} lead={l} now={now} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Captains and crew (PORTALS 9.7): the trips they're on in the next 30 days,
 * the person page's Next 30 days pill. The page shows it only when there
 * are some.
 */
export function NextThirtyDaysList({ work }: { work: NonNullable<PersonPageVM["crewWork"]> }) {
  return (
    <ul className="-mx-2">
      {work.trips.map((t) => (
        <li key={`${t.tripId}-${t.startsAt.getTime()}`}>
          <Link href={`/admin/trips/${t.tripId}`} className={cn(ROW, "items-center")}>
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
  );
}
