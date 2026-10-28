"use client";

import { Fragment, useState, type ReactNode } from "react";
import { formatInTimeZone } from "date-fns-tz";
import {
  Anchor,
  ArrowLeftRight,
  CalendarClock,
  Circle,
  DollarSign,
  FileText,
  Flag,
  History,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Send,
  Sparkles,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import {
  TimelineDay,
  TimelineEntries,
  TimelineEntry,
  type MarkerTone,
} from "@/features/inquiries/components/TimelineEntry";
import { ReplyBox } from "@/features/pipeline/components/ReplyBox";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import type { TripPageVM } from "../../trip-page.types";
import { pageRights } from "./trip-page-rules";

/**
 * The story so far (rule 14.4): the trip's events and every email and text
 * it sent, newest first, by day in the trip's time zone. Two tiers, so it
 * reads like a story: milestones (created, quoted, paid, confirmed, closed)
 * get full markers; notes, contacts, people and edits small ones. The
 * markers and rows are the lead timeline's (TimelineEntry).
 */

interface MarkerStyle {
  Icon: LucideIcon;
  tone: MarkerTone;
  major?: boolean;
}

const MILESTONE = "milestone";
const MONEY = "money";
const COMMS = "comms";
const PEOPLE = "people";
const PROBLEM = "problem";
const QUIET = "quiet";

const STYLES: Record<string, MarkerStyle> = {
  "trip.created": { Icon: Sparkles, tone: MILESTONE, major: true },
  "trip.stage_changed": { Icon: Flag, tone: MILESTONE, major: true },
  "trip.quote_sent": { Icon: Send, tone: MILESTONE, major: true },
  "trip.balance_link_sent": { Icon: Send, tone: COMMS },
  "trip.owner_confirmed": { Icon: Anchor, tone: MILESTONE, major: true },
  "inquiry.converted": { Icon: Sparkles, tone: MILESTONE, major: true },
  "payment.received": { Icon: DollarSign, tone: MONEY, major: true },
  "payment.recorded": { Icon: DollarSign, tone: MONEY, major: true },
  "payment.clearing": { Icon: DollarSign, tone: MONEY },
  "payment.checkout_started": { Icon: DollarSign, tone: QUIET },
  "payment.failed": { Icon: DollarSign, tone: PROBLEM, major: true },
  "payment.corrected": { Icon: DollarSign, tone: PROBLEM },
  "payment.on_closed_trip": { Icon: DollarSign, tone: PROBLEM, major: true },
  "refund.issued": { Icon: DollarSign, tone: PROBLEM, major: true },
  "refund.synced": { Icon: DollarSign, tone: PROBLEM },
  "refund.failed": { Icon: DollarSign, tone: PROBLEM },
  "refund.credit_set": { Icon: DollarSign, tone: QUIET },
  "dispute.opened": { Icon: Flag, tone: PROBLEM, major: true },
  "dispute.updated": { Icon: Flag, tone: PROBLEM },
  "dispute.closed": { Icon: Flag, tone: PROBLEM, major: true },
  "trip.slot_taken": { Icon: Flag, tone: PROBLEM, major: true },
  "trip.import_clash": { Icon: CalendarClock, tone: PROBLEM },
  "trip.priced": { Icon: DollarSign, tone: QUIET },
  "trip.owner_pay_set": { Icon: DollarSign, tone: QUIET },
  "trip.costs_changed": { Icon: DollarSign, tone: QUIET },
  "trip.schedule_changed": { Icon: CalendarClock, tone: QUIET },
  "trip.pay_later_set": { Icon: CalendarClock, tone: QUIET },
  "trip.hold_extended": { Icon: CalendarClock, tone: QUIET },
  "trip.hold_expired": { Icon: CalendarClock, tone: QUIET },
  "trip.rescheduled": { Icon: CalendarClock, tone: QUIET },
  "trip.boat_added": { Icon: ArrowLeftRight, tone: QUIET },
  "trip.boat_swapped": { Icon: ArrowLeftRight, tone: QUIET },
  "trip.boat_dropped": { Icon: ArrowLeftRight, tone: QUIET },
  "trip.captain_assigned": { Icon: Anchor, tone: PEOPLE },
  "trip.crew_changed": { Icon: Users, tone: PEOPLE },
  "trip.claimed": { Icon: UserCog, tone: PEOPLE },
  "trip.assigned": { Icon: UserCog, tone: PEOPLE },
  "trip.brought_by_set": { Icon: UserCog, tone: PEOPLE },
  "note.added": { Icon: FileText, tone: COMMS },
  "contact.logged": { Icon: Phone, tone: COMMS },
  "trip.details_changed": { Icon: Pencil, tone: QUIET },
};

function styleFor(item: TimelineItem): MarkerStyle {
  if (item.kind === "message") {
    const sms = (item.data as { channel?: string } | null)?.channel === "SMS";
    return {
      Icon: sms ? MessageSquare : Mail,
      tone: item.messageStatus === "FAILED" ? PROBLEM : COMMS,
    };
  }
  return (
    STYLES[item.type] ??
    (item.type.startsWith("owner_payout.")
      ? { Icon: DollarSign, tone: QUIET }
      : { Icon: Circle, tone: QUIET })
  );
}

/** Dollar amounts in a summary, bold. */
function withAmounts(text: string): ReactNode {
  const parts = text.split(/(-?\$[\d,]+(?:\.\d{2})?)/g);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    /^-?\$/.test(part) ? (
      <strong key={i} className="font-semibold">
        {part}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

/**
 * The timeline (PORTALS 9.3), under Trip details: the reply box on top
 * (Email · Text · Log a call · Note, the pipeline's ReplyBox), then the
 * story, newest first. On a phone the reply box docks at the bottom of the
 * screen while the timeline is in view.
 */
export function TripTimeline({ trip, className }: { trip: TripPageVM; className?: string }) {
  const tz = trip.timezone;
  const rights = pageRights(trip);
  const day = (d: Date) => formatInTimeZone(d, tz, "yyyy-MM-dd");
  const [today] = useState(() => day(new Date()));
  const [yesterday] = useState(() => day(new Date(Date.now() - 86_400_000)));

  const groups: { key: string; label: string; items: TimelineItem[] }[] = [];
  for (const item of trip.timeline) {
    const key = day(item.at);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else {
      const label =
        key === today
          ? "Today"
          : key === yesterday
            ? "Yesterday"
            : formatInTimeZone(
                item.at,
                tz,
                key.slice(0, 4) === today.slice(0, 4) ? "EEE, MMM d" : "MMM d, yyyy"
              );
      groups.push({ key, label, items: [item] });
    }
  }

  return (
    <GlassPanel title="Timeline" className={cn("gap-4 [--glass-fade:var(--glass)]", className)}>
      {rights.canEdit ? (
        // On a phone the dock is opaque: the timeline scrolls under it.
        <div className="sticky bottom-0 z-30 order-last -mx-5 -mb-5 rounded-b-[inherit] border-t border-glass-border bg-glass-surface px-4 pb-4 pt-3 md:static md:order-none md:mx-0 md:mb-0 md:border-t-0 md:bg-transparent md:p-0">
          <ReplyBox
            target={{ kind: "trip", tripId: trip.tripId }}
            guestName={trip.customer.name}
            email={trip.customer.email}
            phone={trip.customer.phone}
            canText={trip.customer.smsConsent}
          />
        </div>
      ) : null}
      <div className="min-h-0">
        {groups.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <History className="size-6 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">
              Changes, notes, payments and messages will show here.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {groups.map((group) => (
              <section key={group.key}>
                <TimelineDay label={group.label} />
                <TimelineEntries>
                  {group.items.map((item) => {
                    const { Icon, tone, major } = styleFor(item);
                    return (
                      <TimelineEntry
                        key={`${item.kind}-${item.id}`}
                        item={item}
                        icon={Icon}
                        tone={tone}
                        major={major}
                        summary={withAmounts(item.summary)}
                        time={formatInTimeZone(item.at, tz, "h:mm a")}
                      />
                    );
                  })}
                </TimelineEntries>
              </section>
            ))}
          </div>
        )}
      </div>
    </GlassPanel>
  );
}
