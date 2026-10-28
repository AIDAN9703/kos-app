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
import type { MessageStatus } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import { AutoChip, timelineActor } from "@/features/jobs/components/AutoChip";
import { TEAM_TIMEZONE } from "./inquiry-presentation";

/**
 * The activity rail of an inquiry or a customer: events and messages newest
 * first, in day groups with sticky day labels. Two tiers: milestones
 * (received, became a trip, closed, money) get the big hollow ring; routine
 * lines (replies, notes, people, edits) the small one. Rings, not fills, so a
 * marker never reads as a button. Times are in the team's zone, the same on
 * the server and in the browser.
 */

interface MarkerStyle {
  Icon: LucideIcon;
  ring: string;
  major?: boolean;
}

const MILESTONE = "border-primary/70 text-primary-strong";
const MONEY = "border-success/70 text-success";
const COMMS = "border-sky-500/50 text-sky-400";
const PEOPLE = "border-violet-500/50 text-violet-400";
const CLOSED = "border-destructive/60 text-destructive";
const QUIET = "border-border text-muted-foreground";

const STYLES: Record<string, MarkerStyle> = {
  [EVENT_TYPES.INQUIRY_RECEIVED]: { Icon: Sparkles, ring: MILESTONE, major: true },
  [EVENT_TYPES.INQUIRY_CONVERTED]: { Icon: GitBranch, ring: MONEY, major: true },
  [EVENT_TYPES.INQUIRY_CLOSED]: { Icon: Flag, ring: CLOSED, major: true },
  [EVENT_TYPES.INQUIRY_REOPENED]: { Icon: GitBranch, ring: MILESTONE, major: true },
  [EVENT_TYPES.TRIP_CREATED]: { Icon: Sparkles, ring: MILESTONE, major: true },
  [EVENT_TYPES.STAGE_CHANGED]: { Icon: GitBranch, ring: MILESTONE, major: true },
  [EVENT_TYPES.QUOTE_SENT]: { Icon: Mail, ring: MILESTONE, major: true },
  [EVENT_TYPES.INQUIRY_REPLIED]: { Icon: Phone, ring: COMMS },
  [EVENT_TYPES.CONTACT_LOGGED]: { Icon: Phone, ring: COMMS },
  [EVENT_TYPES.NOTE_ADDED]: { Icon: FileText, ring: COMMS },
  [EVENT_TYPES.INQUIRY_CLAIMED]: { Icon: UserCog, ring: PEOPLE },
  [EVENT_TYPES.INQUIRY_ASSIGNED]: { Icon: UserCog, ring: PEOPLE },
  [EVENT_TYPES.CLAIMED]: { Icon: UserCog, ring: PEOPLE },
  [EVENT_TYPES.ASSIGNED]: { Icon: UserCog, ring: PEOPLE },
  [EVENT_TYPES.CUSTOMER_LINKED]: { Icon: UserCog, ring: PEOPLE },
  [EVENT_TYPES.CUSTOMER_UPDATED]: { Icon: Pencil, ring: QUIET },
  [EVENT_TYPES.CONSENT_CHANGED]: { Icon: Pencil, ring: QUIET },
};

function markerFor(item: TimelineItem): MarkerStyle {
  const channel = (item.data as { channel?: string } | null)?.channel;
  if (item.kind === "message") {
    return { Icon: channel === "SMS" ? MessageSquare : Mail, ring: COMMS };
  }
  // A reply sent from the app (Reply): the mail or text icon, not the phone.
  if (channel === "EMAIL" || channel === "SMS") {
    if (item.type === EVENT_TYPES.INQUIRY_REPLIED || item.type === EVENT_TYPES.CONTACT_LOGGED) {
      return { Icon: channel === "SMS" ? MessageSquare : Mail, ring: COMMS };
    }
  }
  if (item.type.startsWith("payment.") || item.type.startsWith("refund.")) {
    return { Icon: DollarSign, ring: MONEY, major: item.type === EVENT_TYPES.PAYMENT_RECEIVED };
  }
  return STYLES[item.type] ?? { Icon: Circle, ring: QUIET };
}

const MESSAGE_STATUS_LABELS: Record<MessageStatus, string> = {
  SENDING: "Sending",
  SENT: "Sent",
  SKIPPED: "Not sent",
  FAILED: "Failed",
};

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
  return item.kind === "message" && item.type === "guest.reply" && (item.messageStatus === "SENT" || item.messageStatus === "SENDING");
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
      title={
        <span className="flex items-center gap-2">
          <History className="size-3.5 text-muted-foreground" />
          {title}
        </span>
      }
      aside={actions}
      className={cn(
        "overflow-hidden pb-2 [--glass-fade:var(--glass)] lg:max-h-[calc(100svh-8rem)]",
        className
      )}
    >
      {composer}
      <div className="-mx-5 min-h-0 flex-1 overflow-y-auto px-5 [scrollbar-gutter:stable]">
        {groups.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <History className="h-6 w-6 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">{emptyText}</p>
          </div>
        ) : (
          <div className="space-y-5">
            {groups.map((group) => (
              <section key={group.key}>
                <div className="sticky top-0 z-20 -mx-1.5 mb-3 flex items-center gap-2 bg-glass-surface px-1.5 py-1.5">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                      group.label === "Today"
                        ? "bg-glass-strong text-foreground"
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
                      const { Icon, ring, major } = markerFor(item);
                      return (
                        <li key={`${item.kind}:${item.id}`} className="relative flex gap-3 py-1">
                          <div className="flex w-8 shrink-0 justify-center">
                            <span
                              className={cn(
                                "relative z-10 flex shrink-0 items-center justify-center rounded-full bg-glass-surface ring-4 ring-glass-surface",
                                major ? "h-8 w-8 border-2" : "mt-0.5 h-6 w-6 border",
                                ring
                              )}
                            >
                              <Icon className={major ? "h-3.5 w-3.5" : "h-3 w-3"} />
                            </span>
                          </div>
                          <div className="min-w-0 flex-1 pt-0.5">
                            <p
                              className={cn(
                                "break-words text-sm leading-snug text-foreground",
                                major ? "font-semibold" : "font-medium"
                              )}
                            >
                              <AutoChip item={item} />
                              {item.summary}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                              <span className="tabular-nums" title={item.at.toISOString()}>
                                {formatInTimeZone(item.at, TEAM_TIMEZONE, "h:mm a")}
                              </span>
                              {timelineActor(item) ? (
                                <>
                                  <span aria-hidden>·</span>
                                  <span className="truncate font-medium text-foreground/70">
                                    {timelineActor(item)}
                                  </span>
                                </>
                              ) : null}
                              {item.messageStatus ? (
                                <span
                                  className={cn(
                                    "rounded bg-muted px-1 py-px text-[10px]",
                                    item.messageStatus === "FAILED" && "text-destructive"
                                  )}
                                >
                                  {MESSAGE_STATUS_LABELS[item.messageStatus]}
                                </span>
                              ) : null}
                            </p>
                            {item.content ? (
                              <div className="mt-1.5 rounded-lg border border-border/60 bg-muted/40 px-2.5 py-1.5">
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
