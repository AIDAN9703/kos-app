"use client";

import { Fragment, useState, type ReactNode } from "react";
import {
  Anchor,
  ArrowLeftRight,
  CalendarClock,
  Circle,
  DollarSign,
  FileText,
  Flag,
  GitBranch,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Send,
  Sparkles,
  UserCog,
  Users,
} from "lucide-react";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import { TimelineStory, type TimelineMarker } from "@/features/inquiries/components/TimelineEntry";
import { guestMessageWords } from "@/features/inquiries/domain/timeline-story";
import { ReplyBox } from "@/features/pipeline/components/ReplyBox";
import { GlassPanel } from "@/shared/admin/components/glass";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import type { TripPageVM } from "../../trip-page.types";
import { pageRights } from "./trip-page-rules";

/**
 * The story so far (rule 14.4): the trip's events and every email and text
 * it sent, newest first, by day on the team's clock (a log: an event reads
 * the same time here and on the person's page), with what came over from
 * the old app folded into "Earlier history". Two tiers, so it reads like a
 * story: milestones (created, quoted, paid, confirmed, closed) get full
 * markers; notes, contacts, people and edits small ones. The markers and
 * rows are the lead timeline's (TimelineEntry); a message to the guest names
 * them ("Emailed Aidan: Payment received").
 */

const STYLES: Record<string, TimelineMarker> = {
  "trip.created": { Icon: Sparkles, tone: "milestone", major: true },
  "trip.stage_changed": { Icon: Flag, tone: "milestone", major: true },
  "trip.quote_sent": { Icon: Send, tone: "milestone", major: true },
  "trip.balance_link_sent": { Icon: Send, tone: "comms" },
  "trip.owner_confirmed": { Icon: Anchor, tone: "milestone", major: true },
  "inquiry.converted": { Icon: Sparkles, tone: "milestone", major: true },
  "payment.received": { Icon: DollarSign, tone: "money", major: true },
  "payment.recorded": { Icon: DollarSign, tone: "money", major: true },
  "payment.clearing": { Icon: DollarSign, tone: "money" },
  "payment.checkout_started": { Icon: DollarSign, tone: "quiet" },
  "payment.checkout_expired": { Icon: DollarSign, tone: "quiet" },
  "payment.failed": { Icon: DollarSign, tone: "problem", major: true },
  "payment.corrected": { Icon: DollarSign, tone: "problem" },
  "payment.on_closed_trip": { Icon: DollarSign, tone: "problem", major: true },
  "refund.issued": { Icon: DollarSign, tone: "problem", major: true },
  "refund.synced": { Icon: DollarSign, tone: "problem" },
  "refund.failed": { Icon: DollarSign, tone: "problem" },
  "refund.credit_set": { Icon: DollarSign, tone: "quiet" },
  "dispute.opened": { Icon: Flag, tone: "problem", major: true },
  "dispute.updated": { Icon: Flag, tone: "problem" },
  "dispute.closed": { Icon: Flag, tone: "problem", major: true },
  "trip.slot_taken": { Icon: Flag, tone: "problem", major: true },
  "trip.import_clash": { Icon: CalendarClock, tone: "problem" },
  "trip.priced": { Icon: DollarSign, tone: "quiet" },
  "trip.owner_pay_set": { Icon: DollarSign, tone: "quiet" },
  "trip.costs_changed": { Icon: DollarSign, tone: "quiet" },
  "trip.schedule_changed": { Icon: CalendarClock, tone: "quiet" },
  "trip.pay_later_set": { Icon: CalendarClock, tone: "quiet" },
  "trip.hold_extended": { Icon: CalendarClock, tone: "quiet" },
  "trip.hold_expired": { Icon: CalendarClock, tone: "quiet" },
  "trip.rescheduled": { Icon: CalendarClock, tone: "quiet" },
  "trip.boat_added": { Icon: ArrowLeftRight, tone: "quiet" },
  "trip.boat_swapped": { Icon: ArrowLeftRight, tone: "quiet" },
  "trip.boat_dropped": { Icon: ArrowLeftRight, tone: "quiet" },
  "trip.captain_assigned": { Icon: Anchor, tone: "people" },
  "trip.crew_changed": { Icon: Users, tone: "people" },
  "trip.claimed": { Icon: UserCog, tone: "people" },
  "trip.assigned": { Icon: UserCog, tone: "people" },
  "trip.brought_by_set": { Icon: UserCog, tone: "people" },
  "note.added": { Icon: FileText, tone: "comms" },
  "contact.logged": { Icon: Phone, tone: "comms" },
  "trip.details_changed": { Icon: Pencil, tone: "quiet" },
  // The old app's rows, in Earlier history.
  "legacy.status_changed": { Icon: GitBranch, tone: "milestone" },
  "lead.created": { Icon: Sparkles, tone: "milestone" },
  "booking.confirmed": { Icon: Anchor, tone: "milestone" },
  "booking.payment_received": { Icon: DollarSign, tone: "money" },
};

function styleFor(item: TimelineItem): TimelineMarker {
  // A logged reply's channel, or its contact method when the viewer gets no event data (a broker).
  const channel = (item.data as { channel?: string } | null)?.channel ?? item.contactMethod;
  if (item.kind === "message") {
    return {
      Icon: channel === "SMS" ? MessageSquare : Mail,
      tone: item.messageStatus === "FAILED" ? "problem" : "comms",
    };
  }
  // A reply sent from the app (the reply box's Email or Text): the mail or text icon, not the phone.
  if (item.type === "contact.logged" && (channel === "EMAIL" || channel === "SMS")) {
    return { Icon: channel === "SMS" ? MessageSquare : Mail, tone: "comms" };
  }
  return (
    STYLES[item.type] ??
    (item.type.startsWith("owner_payout.")
      ? { Icon: DollarSign, tone: "quiet" }
      : { Icon: Circle, tone: "quiet" })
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
 * (Email · Text · Log a call · Note, the pipeline's ReplyBox; a broker's
 * booked trip takes Email and Text only), then the story, newest first,
 * with the old app's rows folded into "Earlier history" (TimelineStory). On
 * a phone the reply box docks at the bottom of the screen while the
 * timeline is in view.
 */
export function TripTimeline({ trip }: { trip: TripPageVM }) {
  const rights = pageRights(trip);
  const [now] = useState(() => new Date());
  const guest = { name: trip.customer.name, tripRef: trip.tripRef };

  return (
    <GlassPanel title="Timeline" className="[--glass-fade:var(--glass)]">
      {rights.canSend ? (
        // On a phone the dock is opaque: the timeline scrolls under it.
        <div className="sticky bottom-0 z-30 order-last -mx-5 -mb-5 rounded-b-[inherit] border-t border-glass-border bg-glass-surface px-4 pb-4 pt-3 md:static md:order-none md:mx-0 md:mb-0 md:border-t-0 md:bg-transparent md:p-0">
          <ReplyBox
            target={{ kind: "trip", tripId: trip.tripId }}
            guestName={trip.customer.name}
            email={trip.customer.email}
            phone={trip.customer.phone}
            canText={trip.customer.smsConsent}
            canNote={rights.canChange}
          />
        </div>
      ) : null}
      <TimelineStory
        items={trip.timeline}
        timeZone={TEAM_TIMEZONE}
        now={now}
        marker={styleFor}
        // "Emailed Aidan: Payment received", not the address and the trip's own reference.
        summary={(item) => withAmounts(guestMessageWords(item, guest))}
        empty="Changes, notes, payments and messages will show here."
      />
    </GlassPanel>
  );
}
