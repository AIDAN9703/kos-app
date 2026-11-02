import type { TimelineItem } from "@/features/history/queries/events.reads";

/**
 * What a timeline shows (rule 14.4; the trip's Timeline and the lead's,
 * person's and owner's activity): the story worth reading, newest first,
 * with what came over from the old app folded into "Earlier history". Pure:
 * it reads the rows the page already has and changes nothing stored.
 *
 * - A reply sent from the app is one line, the event with its words: the
 *   message row that echoes it shows only when it didn't go.
 * - A failure goes once a later row shows the same thing went through (the
 *   same email or text sent, that payment received, a refund from that
 *   payment made, that payout paid), and an old "failed to send" once the
 *   trip moved on.
 * - The old app's rows (its events, its status log, the move itself) are
 *   `earlier`: the move and its bookkeeping lines are dropped, a status
 *   change logged twice is shown once, and every line is reworded into
 *   sentence case, with no raw status names or field names.
 * - A few system lines read in the page's words (recentWords): a team alert
 *   says it emailed the team (not to which address), "Inquiry received:
 *   Website" is "Lead came in from Website", and a broker's change is about
 *   their commission. The trip page names its guest the same way
 *   (guestMessageWords: "Emailed Aidan: Payment received").
 */
export interface TimelineStory {
  /** Everything since the move to the new app, newest first. */
  recent: TimelineItem[];
  /** The old app's history, cleaned up, newest first. */
  earlier: TimelineItem[];
}

/** Two rows this close are one change the old app logged twice. */
const TWIN_MS = 2 * 60_000;

/** The old app's status names, old and older ("draft" and "approved" are pre-2026-09), in words. */
const OLD_STATUS_WORDS: Record<string, string> = {
  inquiry: "Inquiry",
  draft: "Proposed",
  pending: "Proposed",
  proposed: "Proposed",
  approved: "Booked",
  confirmed: "Booked",
  booked: "Booked",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** The old app's field names in "Updated: tripWindow, pricing". */
const OLD_FIELD_WORDS: Record<string, string> = {
  tripWindow: "the times",
  pricing: "the price",
  boatId: "the boat",
  numberOfPassengers: "the guests",
  pickupLocation: "the pickup",
  dropoffLocation: "the drop-off",
  needsCaptain: "the captain",
  customerName: "the guest's name",
  customerEmail: "the guest's email",
  customerPhone: "the guest's phone",
};

/** "Contact logged (PHONE)": how the old app logged a contact. */
const OLD_CONTACT_WORDS: Record<string, string> = {
  PHONE: "Logged a call",
  CALL: "Logged a call",
  EMAIL: "Logged an email",
  SMS: "Logged a text",
  TEXT: "Logged a text",
  WHATSAPP: "Logged a WhatsApp message",
  INSTAGRAM: "Logged an Instagram message",
};

/** What an old row says when it had no words of its own (the migration copied its type). */
const OLD_TYPE_WORDS: Record<string, string> = {
  "booking.created": "Booking created",
  "booking.status_changed": "Status changed",
  "booking.note_added": "Note",
  "booking.contact_logged": "Logged a contact",
  "booking.payment_received": "Payment received",
  "booking.confirmed": "Booking confirmed",
  "booking.dispute_opened": "Payment disputed",
  "booking.dispute_closed": "Dispute closed",
  "booking.updated": "Details changed",
  "booking.assigned_admin_changed": "Assigned",
  "booking.assigned_captain_changed": "Captain changed",
  "booking.crew_member_added": "Crew added",
  "booking.crew_member_removed": "Crew removed",
  "booking.draft_published": "Sent the guest the proposal link",
  "booking.proposal_update_sent": "Updated proposal sent",
  "booking.change_requested": "The guest asked for changes",
  "booking.linked_to_account": "Linked to the guest's account",
  "lead.created": "Inquiry received",
};

/**
 * A failure, the rows that show it went through after all, and the ids in
 * `data` that make a later row the same payment, refund or payout: a
 * person's or an owner's timeline holds other trips, and a trip other boats,
 * so a success elsewhere never hides this one's failure.
 */
const SUPERSEDED_BY: Record<string, { by: readonly string[]; ids: readonly string[] }> = {
  "payment.failed": {
    by: ["payment.received", "payment.recorded"],
    ids: ["paymentId", "paymentIntentId"],
  },
  // A refund tried again from the same payment.
  "refund.failed": { by: ["refund.issued", "refund.synced"], ids: ["refundId", "paymentId"] },
  // The same payout: its transfer tried again, released to their bank, or paid by hand.
  "owner_payout.failed": {
    by: [
      "owner_payout.split",
      "owner_payout.made_up",
      "owner_payout.released",
      "owner_payout.recorded",
    ],
    ids: ["payoutId"],
  },
};

const MIGRATED = "trip.migrated";
const LEGACY_STATUS = "legacy.status_changed";
const OLD_STATUS = "booking.status_changed";
const STAGE_CHANGED = "trip.stage_changed";
const OLD_SUFFIX = /\s*\(before the rebuild\)\s*$/i;
/** "Status: proposed → booked", the old app's event for a status change. */
const OLD_STATUS_LINE = /^status:?\s+([a-z_]+)\s*→\s*([a-z_]+)$/i;
const RAW_TYPE = /^[a-z_]+(\.[a-z_]+)+$/;

function dataOf(item: TimelineItem): Record<string, unknown> {
  return item.data && typeof item.data === "object" ? (item.data as Record<string, unknown>) : {};
}

/** A row the data migration brought over from the old app. */
export function isFromOldApp(item: TimelineItem): boolean {
  if (item.kind !== "event") return false;
  const d = dataOf(item);
  return (
    item.type === MIGRATED ||
    item.type.startsWith("legacy.") ||
    item.type.startsWith("booking.") ||
    item.type.startsWith("lead.") ||
    "legacyBookingId" in d ||
    "legacyInquiryEventId" in d ||
    OLD_SUFFIX.test(item.summary)
  );
}

/** A reply sent from the app: its message row repeats the reply's own event. */
function isEchoOfReply(item: TimelineItem): boolean {
  return (
    item.kind === "message" &&
    item.type === "guest.reply" &&
    (item.messageStatus === "SENT" || item.messageStatus === "SENDING")
  );
}

/** "Payment verified" → "payment verified", to follow a colon; names and acronyms keep their capital. */
function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** "PROPOSED" or "draft" → "Proposed"; an unknown name in sentence case. */
function statusWord(name: string): string {
  const key = name.trim().toLowerCase();
  return OLD_STATUS_WORDS[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ");
}

/** "Proposed → Booked: payment verified". */
function statusLine(from: string | null, to: string, reason: unknown): string {
  const move = from ? `${statusWord(from)} → ${statusWord(to)}` : statusWord(to);
  return typeof reason === "string" && reason.trim()
    ? `${move}: ${lowerFirst(reason.trim())}`
    : move;
}

/** "guest.trip_details" or "booking.payment_received" → "Trip details", "Payment received". */
function typeWords(type: string): string {
  if (OLD_TYPE_WORDS[type]) return OLD_TYPE_WORDS[type];
  const words = (type.split(".").pop() ?? type).replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * An old row's line in today's words, or null to leave it out (the move
 * itself, and the old app's bookkeeping).
 */
function oldAppWords(item: TimelineItem): string | null {
  if (item.type === MIGRATED) return null;
  const d = dataOf(item);
  const summary = item.summary.replace(OLD_SUFFIX, "").trim();
  if (/^financials captured/i.test(summary)) return null;

  if (item.type === LEGACY_STATUS && typeof d.to === "string") {
    return statusLine(typeof d.from === "string" ? d.from : null, d.to, d.reason);
  }
  const status = OLD_STATUS_LINE.exec(summary);
  if (status) return statusLine(status[1], status[2], d.reason);

  const updated = /^updated:\s*(.+)$/i.exec(summary);
  if (updated) {
    const fields = updated[1].split(",").map((f) => f.trim());
    const words = [...new Set(fields.map((f) => OLD_FIELD_WORDS[f] ?? "the details"))];
    return `Changed ${words.join(", ")}`;
  }
  const contact = /^contact logged \(([a-z_]+)\)$/i.exec(summary);
  if (contact) return OLD_CONTACT_WORDS[contact[1].toUpperCase()] ?? "Logged a contact";
  if (/^note \([a-z_]+\)$/i.test(summary)) return "Note";
  // "Draft published" / "Proposal published (customer link)": the guest's link went out.
  if (/^(draft|proposal) published\b/i.test(summary)) return "Sent the guest the proposal link";
  // "Proposal text failed to send — resend from this page": that page is gone.
  if (/failed to send/i.test(summary))
    return summary.replace(/\s*[—-]\s*resend from this page$/i, "");
  if (!summary || summary === item.type || RAW_TYPE.test(summary)) return typeWords(item.type);
  return summary;
}

/** Whether a later row names the same payment, refund or payout (a release names every payout in it). */
function sameMoney(failed: TimelineItem, later: TimelineItem, ids: readonly string[]): boolean {
  const a = dataOf(failed);
  const b = dataOf(later);
  if (ids.some((k) => typeof a[k] === "string" && a[k] === b[k])) return true;
  return (
    typeof a.payoutId === "string" && Array.isArray(b.payoutIds) && b.payoutIds.includes(a.payoutId)
  );
}

/** Whether a later row shows this failure went through after all. */
function supersededFailure(item: TimelineItem, later: TimelineItem[]): boolean {
  if (item.kind === "message") {
    if (item.messageStatus !== "FAILED") return false;
    // The same message: its template, channel, address and subject (which names the trip).
    const d = dataOf(item);
    return later.some(
      (l) =>
        l.kind === "message" &&
        l.type === item.type &&
        dataOf(l).channel === d.channel &&
        dataOf(l).to === d.to &&
        dataOf(l).subject === d.subject &&
        (l.messageStatus === "SENT" || l.messageStatus === "SENDING")
    );
  }
  const rule = SUPERSEDED_BY[item.type];
  return rule ? later.some((l) => rule.by.includes(l.type) && sameMoney(item, l, rule.ids)) : false;
}

/** Stages that are still before the guest said yes, old names and new. */
const BEFORE_BOOKED = /^(inquiry|lead|quoted|proposed|draft|pending)$/i;

/**
 * A status change past the proposal (booked, completed, cancelled), old app
 * or new. The stage comes from the row's data, or from its words when the
 * viewer gets no event data (a broker): "Status PROPOSED → BOOKED",
 * "Quoted → Reserved".
 */
function movedPastProposal(item: TimelineItem): boolean {
  let to: unknown = dataOf(item).to;
  if (typeof to !== "string") {
    if (item.type === LEGACY_STATUS || item.type === OLD_STATUS) {
      to = OLD_STATUS_LINE.exec(item.summary.replace(OLD_SUFFIX, "").trim())?.[2];
    } else if (item.type === STAGE_CHANGED) {
      to = /→\s*(\S+)\s*$/.exec(item.summary)?.[1];
    }
  }
  return (
    (item.type === LEGACY_STATUS || item.type === OLD_STATUS || item.type === STAGE_CHANGED) &&
    typeof to === "string" &&
    !BEFORE_BOOKED.test(to)
  );
}

/** A team alert's address is the team's inbox: the line says who, not where. */
const TEAM_ALERT = "team.alert";

/** A message row's stored line (listTimeline): "Email to a@b.co: Payment received — KOS-1007". */
const MESSAGE_LINE = /^(Email|Text) to [^:]+: (.+)$/;

/**
 * A recent row's line in the page's words, where the stored one reads like
 * the system: a team alert ("Email to luke@…: New inquiry: Maria" → Emailed
 * the team: “New inquiry: Maria”), where a lead came from, who it was
 * assigned to, and a broker's commission change.
 */
function recentWords(item: TimelineItem): string {
  const summary = item.summary;
  if (item.kind === "message") {
    const alert = MESSAGE_LINE.exec(summary);
    if (item.type === TEAM_ALERT && alert) {
      return `${alert[1] === "Text" ? "Texted" : "Emailed"} the team: “${alert[2]}”`;
    }
    return summary;
  }
  const received = /^Inquiry received: (.+)$/.exec(summary);
  if (received) return `Lead came in from ${received[1]}`;
  const assigned = /^Inquiry assigned to (.+)$/.exec(summary);
  if (assigned) return `Assigned to ${assigned[1]}`;
  if (summary === "Inquiry unassigned") return "Unassigned";
  if (summary === "Inquiry claimed") return "Claimed the lead";
  if (summary === "Inquiry reopened") return "Reopened the lead";
  const became = /^Inquiry became (.+)$/.exec(summary);
  if (became) return `Became ${became[1]}`;
  const closed = /^Inquiry closed: (.+)$/.exec(summary);
  if (closed) return `Closed the lead: ${closed[1]}`;
  // "Broker changed on Ana Ruiz: rate set to 10%, now on the team" (their own page names them).
  const broker = /^Broker changed on [^:]+: (.+)$/.exec(summary);
  if (broker) {
    const what = broker[1];
    if (/^rate\b/.test(what)) return `Commission ${what}`;
    if (/^(contact|notes)\b/.test(what)) return `Changed ${what}`;
    return what.charAt(0).toUpperCase() + what.slice(1);
  }
  return summary;
}

/** The trip's guest, as the trip page names them on its timeline (guestMessageWords). */
export interface TimelineGuest {
  /** Their name: the line says the first ("Emailed Aidan"). */
  name: string;
  /** The trip's reference: a subject's " — KOS-1007" says nothing on the trip's own page. */
  tripRef: string;
}

/**
 * A message to the guest in the trip page's words (2026-11-02): "Emailed
 * Aidan: Payment received", not "Email to aidan@…: Payment received —
 * KOS-1007". Their first name, not their address (as a team alert says
 * "Emailed the team"), and the subject without the trip's own reference.
 * Only the guest's messages (the guest.* templates); every other row keeps
 * its words, and the Sent / Not sent chip still says whether it went. Until
 * it went it says "Email to Aidan: …", so a "Not sent" or "Failed" chip
 * never sits next to "Emailed". It reads the stored line, so it works for a
 * broker, who gets no message data.
 */
export function guestMessageWords(item: TimelineItem, guest: TimelineGuest): string {
  if (item.kind !== "message" || !item.type.startsWith("guest.")) return item.summary;
  const line = MESSAGE_LINE.exec(item.summary);
  if (!line) return item.summary;
  const first = guest.name.trim().split(/\s+/)[0] || "the guest";
  const suffix = ` — ${guest.tripRef}`;
  const subject =
    line[2].endsWith(suffix) && line[2].length > suffix.length
      ? line[2].slice(0, -suffix.length)
      : line[2];
  const went = item.messageStatus === undefined || item.messageStatus === "SENT";
  const text = line[1] === "Text";
  const verb = went ? (text ? "Texted" : "Emailed") : text ? "Text to" : "Email to";
  return `${verb} ${first}: ${subject}`;
}

/**
 * The old app's status event and its status log row for one change: moments
 * apart and the same move (a person's timeline holds other trips' changes).
 */
function twins(log: TimelineItem, event: TimelineItem): boolean {
  if (Math.abs(log.at.getTime() - event.at.getTime()) > TWIN_MS) return false;
  const d = dataOf(log);
  const move = OLD_STATUS_LINE.exec(event.summary.replace(OLD_SUFFIX, "").trim());
  if (!move || typeof d.to !== "string") return true;
  return (
    statusWord(move[2]) === statusWord(d.to) &&
    (typeof d.from !== "string" || statusWord(move[1]) === statusWord(d.from))
  );
}

export function timelineStory(items: TimelineItem[]): TimelineStory {
  const rows = items.filter((item) => !isEchoOfReply(item));
  const legacyStatus = rows.filter((r) => r.type === LEGACY_STATUS);
  const recent: TimelineItem[] = [];
  const earlier: TimelineItem[] = [];

  rows.forEach((item, i) => {
    // Newest first: everything before this one in the list happened after it.
    const later = rows.slice(0, i).filter((l) => l.at.getTime() >= item.at.getTime());
    if (!isFromOldApp(item)) {
      if (supersededFailure(item, later)) return;
      const words = recentWords(item);
      recent.push(words === item.summary ? item : { ...item, summary: words });
      return;
    }
    // The old app logged a status change twice (its event and its status log): keep the log's.
    if (item.type === OLD_STATUS && legacyStatus.some((s) => twins(s, item))) return;
    // A proposal that "failed to send" on a trip that then booked (or closed): it reached them.
    if (/failed to send/i.test(item.summary) && later.some(movedPastProposal)) return;
    const words = oldAppWords(item);
    if (words !== null) earlier.push({ ...item, summary: words });
  });

  return { recent, earlier };
}
