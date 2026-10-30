import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import type { BoardRow } from "@/features/trips/board.types";
import { BoatTimes } from "@/features/trips/components/shared/BoatTimes";
import { Money } from "@/features/trips/components/shared/Money";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { TripRef } from "@/features/trips/components/shared/TripRef";
import { CHANNEL_LABELS } from "@/features/trips/trip-presentation";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import type { Channel } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import type { PersonLeadRow } from "../people.types";
import { calendarDayWords, dayWords, teamYear } from "./people-presentation";

const ROW =
  "flex items-start justify-between gap-4 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset";

/**
 * A panel's count on the right of its title, muted: "All 4" when it opens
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
 * not theirs. The year shows only on a trip in another year. A lost or
 * cancelled trip's amount is muted: it isn't money anyone owes.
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
  const thisYear = teamYear(now);
  return (
    <ul className="-mx-2">
      {trips.map((t) => {
        const boat = t.boats[0];
        const closed = t.stage === "LOST" || t.stage === "CANCELLED";
        return (
          <li key={t.tripId}>
            <Link href={`/admin/trips/${t.tripId}`} className={ROW}>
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
function LeadRow({ lead, now }: { lead: PersonLeadRow; now: Date }) {
  const open = lead.status !== "CLOSED";
  const message = lead.message?.trim() || null;
  return (
    <li>
      <Link href={`/admin/trips/leads/${lead.id}`} className={ROW}>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn(
                "inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ring-glass-border",
                open ? "bg-glass-strong text-foreground" : "text-muted-foreground"
              )}
            >
              {open ? "Lead" : "Closed lead"}
            </span>
            <span className="truncate text-sm font-medium text-foreground">
              {lead.boatName ?? "No boat picked"}
            </span>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {[
              CHANNEL_LABELS[lead.channel as Channel] ?? lead.channel,
              lead.preferredDate ? `for ${calendarDayWords(lead.preferredDate, now)}` : null,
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
 * page. A lead that hasn't become a trip is a row here too, on top while
 * it's open (it waits on staff), closed ones last; a converted lead is its
 * trip, listed already.
 */
export function PersonTrips({
  trips,
  tripsTotal,
  leads,
  now,
  emptyText = "No trips yet.",
  allHref = null,
}: {
  trips: BoardRow[];
  tripsTotal: number;
  leads: PersonLeadRow[];
  now: Date;
  emptyText?: string;
  /** Their trips on the Trips list (a search on their email), for the title's "All 4". */
  allHref?: string | null;
}) {
  const open = leads.filter((l) => l.status !== "CLOSED");
  const closed = leads.filter((l) => l.status === "CLOSED");
  const shown = trips.length + leads.length;
  return (
    <GlassPanel
      title="Trips"
      aside={<PanelCount shown={shown} total={tripsTotal + leads.length} href={allHref} />}
    >
      {shown === 0 ? (
        <EmptyLine>{emptyText}</EmptyLine>
      ) : (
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
      )}
    </GlassPanel>
  );
}
