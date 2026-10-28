import { strong, type DraftBlock, type DraftRow, type EmailDraft, type Inline } from "./draft";
import { hi, money } from "./format";
import type { Built } from "./guest";
import type { TemplateData } from "./index";

/**
 * An owner's messages about one charter (PORTALS 7): the ask and its
 * reminder, the notice when a pre-approved boat is booked or a charter
 * changes, the cancel, an answer staff recorded for them, and a date given
 * back. No guest contact and no guest price, ever (Luke #12); a manager's
 * copy has no pay (4.3). Pure.
 */

/** The templates in this file (account.ts holds the other owner mail). */
export type OwnerCharterTemplate =
  | "owner.confirm_request"
  | "owner.confirm_reminder"
  | "owner.new_booking"
  | "owner.trip_changed"
  | "owner.trip_cancelled"
  | "owner.answer_recorded"
  | "owner.date_released";

/** One charter as its owner reads it. Plain JSON: it's stored on the message row. */
export interface OwnerCharterNote {
  /** For the greeting; null greets "there". */
  ownerName: string | null;
  tripRef: string;
  boatName: string;
  /** "Sat, Nov 28 · 11:00 AM – 3:00 PM EST". */
  localWhen: string;
  /** "Sat Nov 28, 11 AM–3 PM", for texts. */
  shortWhen: string;
  guestCount: number;
  occasion: string | null;
  /** The pickup, else the boat's dock. */
  place: string | null;
  /** What the owner earns; null on a manager's copy. */
  payCents: number | null;
  /** The answer link (/o/…) or the portal's charter page. */
  url: string;
}

function charterRows(c: OwnerCharterNote): DraftRow[] {
  const rows: DraftRow[] = [
    { label: "Charter", value: c.tripRef },
    { label: "Yacht", value: c.boatName },
    { label: "When", value: c.localWhen },
    { label: "Guests", value: String(c.guestCount) },
  ];
  if (c.occasion) rows.push({ label: "Occasion", value: c.occasion });
  if (c.place) rows.push({ label: "Where", value: c.place });
  if (c.payCents !== null) rows.push({ label: "You earn", value: money(c.payCents), strong: true });
  return rows;
}

function ownerEmail(
  c: OwnerCharterNote,
  i: {
    subject: string;
    previewText: string;
    lead: Inline;
    more?: (string | null)[];
    button: string | null;
    footnote?: string | null;
  }
): EmailDraft {
  const blocks: DraftBlock[] = [{ kind: "paragraph", text: i.lead }];
  for (const line of i.more ?? []) if (line) blocks.push({ kind: "paragraph", text: line });
  blocks.push({ kind: "rows", title: "The charter", rows: charterRows(c) });
  if (i.button) blocks.push({ kind: "action", label: i.button, url: c.url });
  if (i.footnote) blocks.push({ kind: "note", text: i.footnote });
  return {
    subject: i.subject,
    previewText: i.previewText,
    layout: "brand",
    greeting: hi(c.ownerName),
    blocks,
    signOff: null,
    footer: "contact",
  };
}

/** "8 guests (anniversary)". */
const party = (c: OwnerCharterNote) =>
  `${c.guestCount} ${c.guestCount === 1 ? "guest" : "guests"}${c.occasion ? ` (${c.occasion.toLowerCase()})` : ""}`;

const earn = (c: OwnerCharterNote) => (c.payCents !== null ? ` You'd earn ${money(c.payCents)}.` : "");

/** The URL without its scheme, as the text shows it: kosyachts.com/o/x7Kq… */
const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "");

function ask(d: TemplateData["owner.confirm_request"], reminder: boolean): Built {
  const c = d.charter;
  const changed = d.changed ? `Changed: ${d.changed}.` : null;
  const lead: Inline = reminder
    ? ["A reminder: can ", strong(c.boatName), " do ", strong(c.localWhen), "?"]
    : ["Can ", strong(c.boatName), " do ", strong(c.localWhen), "?"];
  return {
    email: ownerEmail(c, {
      subject: `${reminder ? "Reminder: " : ""}Can ${c.boatName} do ${c.shortWhen}?`,
      previewText: `Answer by ${d.answerBy}. Not booked yet: the guest pays after you say yes.`,
      lead,
      more: [
        changed,
        "Not booked yet: the guest pays after you say yes.",
        `Please answer by ${d.answerBy}.`,
      ],
      button: "Answer",
      footnote: "The link works without signing in.",
    }),
    sms:
      `KOS Yachts: ${reminder ? "reminder, " : ""}can ${c.boatName} do ${c.shortWhen}, ${party(c)}?` +
      `${changed ? ` ${changed}` : ""}${earn(c)} Not booked yet. Answer by ${d.answerBy}: ${bare(c.url)}`,
  };
}

export const ownerTemplates = {
  "owner.confirm_request": (d: TemplateData["owner.confirm_request"]): Built => ask(d, false),

  "owner.confirm_reminder": (d: TemplateData["owner.confirm_request"]): Built => ask(d, true),

  /** A guest booked a charter: told, with "Can't do it" for a pre-approved boat (7.11). */
  "owner.new_booking": (d: TemplateData["owner.new_booking"]): Built => {
    const c = d.charter;
    return {
      email: ownerEmail(c, {
        subject: `Booked: ${c.boatName}, ${c.shortWhen}`,
        previewText: `${c.tripRef} is booked: the guest paid.`,
        lead: [strong(c.boatName), " is booked for ", strong(c.localWhen), ": the guest paid."],
        more: [d.canDecline ? "Can't do it after all? Tell us from the charter page right away." : null],
        button: d.canDecline ? "Open the charter" : "See the charter",
      }),
      sms:
        `KOS Yachts: ${c.boatName} is booked ${c.shortWhen}, ${party(c)}.` +
        `${d.canDecline ? ` Can't do it? ${bare(c.url)}` : ""}`,
    };
  },

  /** A booked charter's time or length changed on a pre-approved boat (7.11). */
  "owner.trip_changed": (d: TemplateData["owner.trip_changed"]): Built => {
    const c = d.charter;
    return {
      email: ownerEmail(c, {
        subject: `Changed: ${c.boatName}, ${c.shortWhen}`,
        previewText: `${c.tripRef} changed: ${d.changed}.`,
        lead: ["The charter on ", strong(c.boatName), " changed: ", d.changed, "."],
        more: ["Can't do the new time? Tell us from the charter page right away."],
        button: "Open the charter",
      }),
      sms: `KOS Yachts: ${c.tripRef} on ${c.boatName} changed: ${d.changed}. Can't do it? ${bare(c.url)}`,
    };
  },

  /** The trip was cancelled, or the boat taken off it (10.1 row 17). */
  "owner.trip_cancelled": (d: TemplateData["owner.trip_cancelled"]): Built => {
    const c = d.charter;
    const what = d.dropped ? "isn't needed for" : "is cancelled for";
    return {
      email: ownerEmail(c, {
        subject: `Cancelled: ${c.boatName}, ${c.shortWhen}`,
        previewText: `${c.tripRef} on ${c.boatName} is off.`,
        lead: [strong(c.boatName), ` ${what} `, strong(c.localWhen), "."],
        more: [
          d.booked
            ? "If you're owed anything for it, KOS Yachts will email you once your share is settled."
            : "The date is yours again.",
        ],
        button: null,
      }),
      sms: `KOS Yachts: ${c.tripRef} on ${c.boatName}, ${c.shortWhen}, is off. ${d.booked ? "We'll email you about your share." : "The date is yours again."}`,
    };
  },

  /** Staff recorded the owner's yes or no from a call or a text (Answer for the owner). */
  "owner.answer_recorded": (d: TemplateData["owner.answer_recorded"]): Built => {
    const c = d.charter;
    const who = d.recordedBy ? `${d.recordedBy} at KOS Yachts` : "KOS Yachts";
    const said = d.answer === "YES" ? "yes" : `no${d.reason ? ` (${d.reason.toLowerCase()})` : ""}`;
    return {
      email: ownerEmail(c, {
        subject: `We recorded your ${d.answer === "YES" ? "yes" : "no"}: ${c.boatName}, ${c.shortWhen}`,
        previewText: `${who} recorded your ${said} ${d.via === "TEXT" ? "from your text" : "from your call"}.`,
        lead: `${who} recorded your ${said} for this charter, ${d.via === "TEXT" ? "from your text" : "from your call"}.`,
        more: ["Not right? Reply to this email or call us."],
        button: "See the charter",
      }),
      sms: `KOS Yachts: we recorded your ${said} for ${c.boatName}, ${c.shortWhen}. Not right? Call us.`,
    };
  },

  /** The guest didn't pay in time after the owner's yes: the date is free again (10.1 row 19). */
  "owner.date_released": (d: TemplateData["owner.date_released"]): Built => {
    const c = d.charter;
    return {
      email: ownerEmail(c, {
        subject: `Not booked: ${c.boatName}, ${c.shortWhen}`,
        previewText: "The guest didn't book in time. The date is yours again.",
        lead: ["The guest didn't book ", strong(c.boatName), " for ", strong(c.localWhen), " in time."],
        more: ["The date is yours again. Thanks for saying yes."],
        button: null,
      }),
      sms: `KOS Yachts: the guest didn't book ${c.boatName}, ${c.shortWhen}. The date is yours again.`,
    };
  },
} satisfies {
  [K in keyof TemplateData as K extends OwnerCharterTemplate ? K : never]: (
    d: TemplateData[K]
  ) => Built;
};
