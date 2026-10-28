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
import { AutoChip, timelineActor } from "@/features/jobs/components/AutoChip";
import { ReplyBox } from "@/features/pipeline/components/ReplyBox";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import type { TripPageVM } from "../../trip-page.types";
import { pageRights } from "./trip-page-rules";

/**
 * The story so far (rule 14.4): the trip's events and every email and text
 * it sent, newest first, by day in the trip's time zone. Two tiers, so it
 * reads like a story: milestones (created, quoted, paid, confirmed, closed)
 * get full markers; notes, contacts, people and edits small ones. Families:
 * money green, messages sky, people violet, edits quiet.
 */

interface MarkerStyle {
  Icon: LucideIcon;
  ring: string;
  major?: boolean;
}

const MILESTONE = "border-foreground/50 text-foreground";
const MONEY = "border-success/70 text-success";
const COMMS = "border-info/60 text-info";
const PEOPLE = "border-violet-500/50 text-violet-400";
const PROBLEM = "border-destructive/70 text-destructive";
const QUIET = "border-border text-muted-foreground";

const STYLES: Record<string, MarkerStyle> = {
  "trip.created": { Icon: Sparkles, ring: MILESTONE, major: true },
  "trip.stage_changed": { Icon: Flag, ring: MILESTONE, major: true },
  "trip.quote_sent": { Icon: Send, ring: MILESTONE, major: true },
  "trip.balance_link_sent": { Icon: Send, ring: COMMS },
  "trip.owner_confirmed": { Icon: Anchor, ring: MILESTONE, major: true },
  "inquiry.converted": { Icon: Sparkles, ring: MILESTONE, major: true },
  "payment.received": { Icon: DollarSign, ring: MONEY, major: true },
  "payment.recorded": { Icon: DollarSign, ring: MONEY, major: true },
  "payment.clearing": { Icon: DollarSign, ring: MONEY },
  "payment.checkout_started": { Icon: DollarSign, ring: QUIET },
  "payment.failed": { Icon: DollarSign, ring: PROBLEM, major: true },
  "payment.corrected": { Icon: DollarSign, ring: PROBLEM },
  "payment.on_closed_trip": { Icon: DollarSign, ring: PROBLEM, major: true },
  "refund.issued": { Icon: DollarSign, ring: PROBLEM, major: true },
  "refund.synced": { Icon: DollarSign, ring: PROBLEM },
  "refund.failed": { Icon: DollarSign, ring: PROBLEM },
  "refund.credit_set": { Icon: DollarSign, ring: QUIET },
  "dispute.opened": { Icon: Flag, ring: PROBLEM, major: true },
  "dispute.updated": { Icon: Flag, ring: PROBLEM },
  "dispute.closed": { Icon: Flag, ring: PROBLEM, major: true },
  "trip.slot_taken": { Icon: Flag, ring: PROBLEM, major: true },
  "trip.import_clash": { Icon: CalendarClock, ring: PROBLEM },
  "trip.priced": { Icon: DollarSign, ring: QUIET },
  "trip.owner_pay_set": { Icon: DollarSign, ring: QUIET },
  "trip.costs_changed": { Icon: DollarSign, ring: QUIET },
  "trip.schedule_changed": { Icon: CalendarClock, ring: QUIET },
  "trip.pay_later_set": { Icon: CalendarClock, ring: QUIET },
  "trip.hold_extended": { Icon: CalendarClock, ring: QUIET },
  "trip.hold_expired": { Icon: CalendarClock, ring: QUIET },
  "trip.rescheduled": { Icon: CalendarClock, ring: QUIET },
  "trip.boat_added": { Icon: ArrowLeftRight, ring: QUIET },
  "trip.boat_swapped": { Icon: ArrowLeftRight, ring: QUIET },
  "trip.boat_dropped": { Icon: ArrowLeftRight, ring: QUIET },
  "trip.captain_assigned": { Icon: Anchor, ring: PEOPLE },
  "trip.crew_changed": { Icon: Users, ring: PEOPLE },
  "trip.claimed": { Icon: UserCog, ring: PEOPLE },
  "trip.assigned": { Icon: UserCog, ring: PEOPLE },
  "trip.brought_by_set": { Icon: UserCog, ring: PEOPLE },
  "note.added": { Icon: FileText, ring: COMMS },
  "contact.logged": { Icon: Phone, ring: COMMS },
  "trip.details_changed": { Icon: Pencil, ring: QUIET },
};

function styleFor(item: TimelineItem): MarkerStyle {
  if (item.kind === "message") {
    const sms = (item.data as { channel?: string } | null)?.channel === "SMS";
    return {
      Icon: sms ? MessageSquare : Mail,
      ring: item.messageStatus === "FAILED" ? PROBLEM : COMMS,
    };
  }
  return (
    STYLES[item.type] ??
    (item.type.startsWith("owner_payout.") ? { Icon: DollarSign, ring: QUIET } : { Icon: Circle, ring: QUIET })
  );
}

const MESSAGE_STATUS: Record<NonNullable<TimelineItem["messageStatus"]>, string> = {
  SENDING: "Sending",
  SENT: "Sent",
  SKIPPED: "Not sent",
  FAILED: "Failed",
};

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
            : formatInTimeZone(item.at, tz, key.slice(0, 4) === today.slice(0, 4) ? "EEE, MMM d" : "MMM d, yyyy");
      groups.push({ key, label, items: [item] });
    }
  }

  return (
    <GlassPanel
      title={
        <span className="flex items-center gap-2 text-[15px]">
          <History className="size-3.5 text-muted-foreground" />
          Timeline
        </span>
      }
      className={cn("gap-4 [--glass-fade:var(--glass)]", className)}
    >
      {rights.canEdit ? (
        <div className="sticky bottom-0 z-30 order-last -mx-5 -mb-5 rounded-b-[inherit] bg-background/85 px-3 pb-3 pt-2 backdrop-blur-xl md:static md:order-none md:mx-0 md:mb-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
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
                <div className="mb-3 flex items-center gap-2 py-1.5">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                      group.label === "Today"
                        ? "bg-foreground/10 text-foreground"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {group.label}
                  </span>
                  <span className="h-px flex-1 bg-border/70" aria-hidden />
                </div>
                <div className="relative">
                  <div
                    className="absolute bottom-0 left-[15px] top-0 w-px bg-gradient-to-b from-transparent via-muted-foreground/30 to-transparent"
                    aria-hidden
                  />
                  <ol className="space-y-4">
                    {group.items.map((item) => {
                      const { Icon, ring, major } = styleFor(item);
                      const actor = timelineActor(item);
                      return (
                        <li key={`${item.kind}-${item.id}`} className="relative flex gap-3 py-1">
                          <div className="flex w-8 shrink-0 justify-center">
                            <span
                              className={cn(
                                "relative z-10 flex shrink-0 items-center justify-center rounded-full bg-glass-surface ring-4 ring-glass-surface",
                                major ? "size-8 border-2" : "mt-0.5 size-6 border",
                                ring
                              )}
                            >
                              <Icon className={major ? "size-3.5" : "size-3"} />
                            </span>
                          </div>
                          <div className="min-w-0 flex-1 pt-0.5">
                            <p
                              className={cn(
                                "text-sm leading-snug text-foreground",
                                major ? "font-semibold" : "font-medium"
                              )}
                            >
                              <AutoChip item={item} />
                              {withAmounts(item.summary)}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                              <span className="tabular-nums">{formatInTimeZone(item.at, tz, "h:mm a")}</span>
                              {actor ? (
                                <>
                                  <span aria-hidden>·</span>
                                  <span className="truncate font-medium text-foreground/70">{actor}</span>
                                </>
                              ) : null}
                              {item.messageStatus ? (
                                <span
                                  className={cn(
                                    "rounded px-1 py-px text-[10px]",
                                    item.messageStatus === "FAILED"
                                      ? "bg-destructive-soft text-destructive"
                                      : "bg-muted"
                                  )}
                                >
                                  {MESSAGE_STATUS[item.messageStatus]}
                                </span>
                              ) : null}
                            </p>
                            {item.content ? (
                              <div className="mt-1.5 rounded-lg bg-glass-inset px-2.5 py-1.5">
                                <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/90">
                                  {item.content}
                                </p>
                              </div>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </GlassPanel>
  );
}
