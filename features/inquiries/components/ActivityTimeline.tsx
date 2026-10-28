import type { ReactNode } from "react";
import { formatInTimeZone } from "date-fns-tz";
import {
  Circle,
  DollarSign,
  FileText,
  Flag,
  GitBranch,
  History,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Sparkles,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { cn } from "@/shared/lib/utils/general-utils";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import { TEAM_TIMEZONE } from "./inquiry-presentation";
import { TimelineDay, TimelineEntries, TimelineEntry, type MarkerTone } from "./TimelineEntry";

/**
 * The activity rail of an inquiry or a customer: events and messages newest
 * first, in day groups with sticky day labels. Two tiers: milestones
 * (received, became a trip, closed, money) get the big hollow ring; routine
 * lines (replies, notes, people, edits) the small one; the rows are the trip
 * timeline's (TimelineEntry). Times are in the team's zone, the same on the
 * server and in the browser.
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
const CLOSED = "problem";
const QUIET = "quiet";

const STYLES: Record<string, MarkerStyle> = {
  [EVENT_TYPES.INQUIRY_RECEIVED]: { Icon: Sparkles, tone: MILESTONE, major: true },
  [EVENT_TYPES.INQUIRY_CONVERTED]: { Icon: GitBranch, tone: MONEY, major: true },
  [EVENT_TYPES.INQUIRY_CLOSED]: { Icon: Flag, tone: CLOSED, major: true },
  [EVENT_TYPES.INQUIRY_REOPENED]: { Icon: GitBranch, tone: MILESTONE, major: true },
  [EVENT_TYPES.TRIP_CREATED]: { Icon: Sparkles, tone: MILESTONE, major: true },
  [EVENT_TYPES.STAGE_CHANGED]: { Icon: GitBranch, tone: MILESTONE, major: true },
  [EVENT_TYPES.QUOTE_SENT]: { Icon: Mail, tone: MILESTONE, major: true },
  [EVENT_TYPES.INQUIRY_REPLIED]: { Icon: Phone, tone: COMMS },
  [EVENT_TYPES.CONTACT_LOGGED]: { Icon: Phone, tone: COMMS },
  [EVENT_TYPES.NOTE_ADDED]: { Icon: FileText, tone: COMMS },
  [EVENT_TYPES.INQUIRY_CLAIMED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.INQUIRY_ASSIGNED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.CLAIMED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.ASSIGNED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.CUSTOMER_LINKED]: { Icon: UserCog, tone: PEOPLE },
  [EVENT_TYPES.CUSTOMER_UPDATED]: { Icon: Pencil, tone: QUIET },
  [EVENT_TYPES.CONSENT_CHANGED]: { Icon: Pencil, tone: QUIET },
};

function markerFor(item: TimelineItem): MarkerStyle {
  const channel = (item.data as { channel?: string } | null)?.channel;
  if (item.kind === "message") {
    return { Icon: channel === "SMS" ? MessageSquare : Mail, tone: COMMS };
  }
  // A reply sent from the app (Reply): the mail or text icon, not the phone.
  if (channel === "EMAIL" || channel === "SMS") {
    if (item.type === EVENT_TYPES.INQUIRY_REPLIED || item.type === EVENT_TYPES.CONTACT_LOGGED) {
      return { Icon: channel === "SMS" ? MessageSquare : Mail, tone: COMMS };
    }
  }
  if (item.type.startsWith("payment.") || item.type.startsWith("refund.")) {
    return { Icon: DollarSign, tone: MONEY, major: item.type === EVENT_TYPES.PAYMENT_RECEIVED };
  }
  return STYLES[item.type] ?? { Icon: Circle, tone: QUIET };
}

function dayKey(at: Date) {
  return formatInTimeZone(at, TEAM_TIMEZONE, "yyyy-MM-dd");
}

function dayLabel(key: string, at: Date, now: Date): string {
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  const sameYear =
    formatInTimeZone(at, TEAM_TIMEZONE, "yyyy") === formatInTimeZone(now, TEAM_TIMEZONE, "yyyy");
  return formatInTimeZone(at, TEAM_TIMEZONE, sameYear ? "EEE, MMM d" : "MMM d, yyyy");
}

/**
 * A reply sent from the app is one line: the event with the words. Its
 * message row shows only when it didn't go (failed or not sent).
 */
function isEchoOfReply(item: TimelineItem): boolean {
  return (
    item.kind === "message" &&
    item.type === "guest.reply" &&
    (item.messageStatus === "SENT" || item.messageStatus === "SENDING")
  );
}

export function ActivityTimeline({
  items,
  now,
  title = "Activity",
  actions,
  composer,
  emptyText = "Replies, notes and messages will show here.",
  className,
}: {
  items: TimelineItem[];
  now: Date;
  title?: string;
  /** Header controls, top right. */
  actions?: ReactNode;
  /** The reply box, above the entries (the lead face). */
  composer?: ReactNode;
  emptyText?: string;
  className?: string;
}) {
  const groups: { key: string; label: string; items: TimelineItem[] }[] = [];
  for (const item of items) {
    if (isEchoOfReply(item)) continue;
    const key = dayKey(item.at);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(key, item.at, now), items: [item] });
  }

  return (
    <GlassPanel
      title={title}
      aside={actions}
      className={cn(
        "gap-4 overflow-hidden pb-2 [--glass-fade:var(--glass)] lg:max-h-[calc(100svh-8rem)]",
        className
      )}
    >
      {composer}
      <div className="-mx-5 min-h-0 flex-1 overflow-y-auto px-5 [scrollbar-gutter:stable]">
        {groups.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <History className="size-6 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">{emptyText}</p>
          </div>
        ) : (
          <div className="space-y-5">
            {groups.map((group) => (
              <section key={group.key}>
                <TimelineDay label={group.label} sticky />
                <TimelineEntries>
                  {group.items.map((item) => {
                    const { Icon, tone, major } = markerFor(item);
                    return (
                      <TimelineEntry
                        key={`${item.kind}:${item.id}`}
                        item={item}
                        icon={Icon}
                        tone={tone}
                        major={major}
                        time={formatInTimeZone(item.at, TEAM_TIMEZONE, "h:mm a")}
                        timeTitle={item.at.toISOString()}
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
