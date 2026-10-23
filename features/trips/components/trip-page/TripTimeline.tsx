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
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { CONTACT_METHODS, type ContactMethod } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import { addTripNoteAction, logTripContactAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import { pageRights } from "./trip-page-rules";
import { useTripRunner } from "./TripRunner";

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
        <span className="flex items-center gap-2">
          <History className="size-3.5 text-muted-foreground" />
          Activity
        </span>
      }
      aside={rights.canEdit ? <ActivityComposer tripId={trip.tripId} /> : undefined}
      className={cn(
        "overflow-hidden pb-2 [--glass-fade:var(--glass)] lg:max-h-[calc(100svh-8rem)]",
        className
      )}
    >
      <div className="-mx-5 min-h-0 flex-1 overflow-y-auto px-5 [scrollbar-gutter:stable]">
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
                <div className="sticky top-0 z-20 -mx-1.5 mb-3 flex items-center gap-2 bg-glass-surface px-1.5 py-1.5">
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
                              {withAmounts(item.summary)}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                              <span className="tabular-nums">{formatInTimeZone(item.at, tz, "h:mm a")}</span>
                              {item.actorName ? (
                                <>
                                  <span aria-hidden>·</span>
                                  <span className="truncate font-medium text-foreground/70">
                                    {item.actorName}
                                  </span>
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

const CONTACT_LABELS: Record<ContactMethod, string> = {
  PHONE: "Phone",
  EMAIL: "Email",
  SMS: "Text",
  IN_PERSON: "In person",
  OTHER: "Other",
};

/** Log a call or a text, or leave a note: the two verbs that write the timeline. */
function ActivityComposer({ tripId }: { tripId: string }) {
  const run = useTripRunner();
  const [open, setOpen] = useState<"contact" | "note" | null>(null);
  const [method, setMethod] = useState<ContactMethod>("PHONE");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() =>
      open === "contact"
        ? logTripContactAction({ tripId, method, summary: text })
        : addTripNoteAction({ tripId, content: text })
    );
    setBusy(false);
    if (r.ok) {
      setOpen(null);
      setText("");
    }
  }

  return (
    <>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          variant="glass"
          size="sm"
          className="h-8 gap-1.5 border-0 px-3 text-xs"
          onClick={() => setOpen("contact")}
        >
          <Phone className="size-3.5" />
          Log contact
        </Button>
        <Button
          variant="glass"
          size="sm"
          className="h-8 gap-1.5 border-0 px-3 text-xs"
          onClick={() => setOpen("note")}
        >
          <FileText className="size-3.5" />
          Note
        </Button>
      </div>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="rounded-2xl">
          <form onSubmit={submit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{open === "contact" ? "Log contact" : "Add a note"}</DialogTitle>
              <DialogDescription>
                {open === "contact"
                  ? "A call, text or meeting with the guest, so the team knows where it stands."
                  : "Staff only. The guest never sees it."}
              </DialogDescription>
            </DialogHeader>
            {open === "contact" ? (
              <div className="space-y-1.5">
                <Label>How</Label>
                <Select value={method} onValueChange={(v) => setMethod(v as ContactMethod)}>
                  <SelectTrigger className="h-10 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONTACT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {CONTACT_LABELS[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={open === "contact" ? "What was said?" : "The note"}
              rows={3}
              className="resize-none rounded-xl"
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="glass" className="border-0" onClick={() => setOpen(null)}>
                Cancel
              </Button>
              <Button type="submit" className="rounded-full px-5" disabled={busy || !text.trim()}>
                {open === "contact" ? "Log contact" : "Add note"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
