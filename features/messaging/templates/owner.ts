import {
  KOS_CONTACT_PHONE,
  strong,
  type DraftBlock,
  type DraftRow,
  type EmailDraft,
  type Inline,
} from "./draft";
import { hi, money } from "./format";
import type { Built } from "./guest";
import type { TemplateData } from "./index";

/**
 * An owner's messages about one charter (PORTALS 7): the ask and its
 * reminder, the notice when the guest pays, the cancel, an answer staff
 * recorded for them, and a date given back. Each email names the guest with
 * their email and phone and the price
 * KOS charged (A2), for Owners and Managers alike; a manager's copy has no
 * pay (4.3). Texts keep to the boat, the time and the party. Also the notice
 * to every Owner when the account's payout details change
 * (payoutDetailsChangedEmail). Pure.
 */

/** The templates in this file (account.ts holds the other owner mail). */
export type OwnerCharterTemplate =
  | "owner.confirm_request"
  | "owner.confirm_reminder"
  | "owner.new_booking"
  | "owner.trip_cancelled"
  | "owner.answer_recorded"
  | "owner.date_released"
  | "owner.payout_details_changed";

/** One charter as its owner reads it. Plain JSON: it's stored on the message row. */
export interface OwnerCharterNote {
  /** For the greeting; null greets "there". */
  ownerName: string | null;
  tripRef: string;
  boatName: string;
  /** "Sat, Nov 28 · 11:00 AM – 3:00 PM EST". */
  localWhen: string;
  /** "Sat Nov 28, 11 AM–3 PM EST", for texts and subjects. */
  shortWhen: string;
  guestCount: number;
  occasion: string | null;
  /** The pickup, else the boat's dock. */
  place: string | null;
  /** The guest has paid (Reserved or Confirmed): an ask then waits only on the owner's yes. */
  booked: boolean;
  /** The guest's name, email and phone ("+1 (305) 555-0142"), for the email (A2). */
  guest: { name: string; email: string | null; phone: string | null };
  /** What KOS charges the guest for the whole trip; null before it has a price. */
  guestPriceCents: number | null;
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
  rows.push({ label: "Guest", value: c.guest.name });
  if (c.guest.email) rows.push({ label: "Email", value: c.guest.email });
  if (c.guest.phone) rows.push({ label: "Phone", value: c.guest.phone });
  if (c.guestPriceCents !== null) rows.push({ label: "Trip price", value: money(c.guestPriceCents) });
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
  // The guest may pay before the owner answers; KOS confirms the booking after their yes (B36).
  const status = c.booked
    ? "The guest has paid. KOS Yachts confirms the booking once you say yes."
    : "Not booked yet: the guest hasn't paid.";
  const lead: Inline = reminder
    ? ["A reminder: can ", strong(c.boatName), " do ", strong(c.localWhen), "?"]
    : ["Can ", strong(c.boatName), " do ", strong(c.localWhen), "?"];
  return {
    email: ownerEmail(c, {
      subject: `${reminder ? "Reminder: " : ""}Can ${c.boatName} do ${c.shortWhen}?`,
      previewText: `Answer by ${d.answerBy}. ${status}`,
      lead,
      more: [changed, status, `Please answer by ${d.answerBy}.`],
      button: "Answer",
      footnote: "The link works without signing in.",
    }),
    sms:
      `KOS Yachts: ${reminder ? "reminder, " : ""}can ${c.boatName} do ${c.shortWhen}, ${party(c)}?` +
      `${changed ? ` ${changed}` : ""}${earn(c)} ${c.booked ? "The guest has paid." : "Not booked yet."} Answer by ${d.answerBy}: ${bare(c.url)}`,
  };
}

export const ownerTemplates = {
  "owner.confirm_request": (d: TemplateData["owner.confirm_request"]): Built => ask(d, false),

  "owner.confirm_reminder": (d: TemplateData["owner.confirm_request"]): Built => ask(d, true),

  /** A guest paid for a charter (7.11): booked on the owner's yes, or still waiting on it. */
  "owner.new_booking": (d: TemplateData["owner.new_booking"]): Built => {
    const c = d.charter;
    if (d.answerBy) {
      return {
        email: ownerEmail(c, {
          subject: `The guest paid: can ${c.boatName} do ${c.shortWhen}?`,
          previewText: `The guest paid for ${c.tripRef}. Answer by ${d.answerBy}.`,
          lead: ["The guest has paid for ", strong(c.boatName), " on ", strong(c.localWhen), "."],
          more: ["KOS Yachts confirms the booking once you say yes.", `Please answer by ${d.answerBy}.`],
          button: "Answer",
          footnote: "The link works without signing in.",
        }),
        sms: `KOS Yachts: the guest has paid for ${c.boatName} ${c.shortWhen}, ${party(c)}. Answer by ${d.answerBy}: ${bare(c.url)}`,
      };
    }
    return {
      email: ownerEmail(c, {
        subject: `Booked: ${c.boatName}, ${c.shortWhen}`,
        previewText: `${c.tripRef} is booked: the guest paid.`,
        lead: [strong(c.boatName), " is booked for ", strong(c.localWhen), ": the guest paid."],
        button: "See the charter",
      }),
      sms: `KOS Yachts: ${c.boatName} is booked ${c.shortWhen}, ${party(c)}.`,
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

  /** An Owner changed where the account's pay goes (AUTH-4). Email only. */
  "owner.payout_details_changed": (d: TemplateData["owner.payout_details_changed"]): Built =>
    payoutDetailsChangedEmail(d),
} satisfies {
  [K in keyof TemplateData as K extends OwnerCharterTemplate ? K : never]: (
    d: TemplateData[K]
  ) => Built;
};

/**
 * An Owner changed the account's Zelle contact or payout method (AUTH-4).
 * Plain JSON: it's stored on the message row.
 */
export interface OwnerPayoutDetailsChanged {
  /** For the greeting; null greets "there". */
  ownerName: string | null;
  accountName: string;
  /** Each changed detail: "Zelle contact" or "Paid by", with the old and new value ("None" for none). */
  changes: { label: string; was: string; now: string }[];
  /** When it was saved, worded on the team's clock: "Fri, Oct 30 at 6:05 PM EDT". */
  when: string;
  /** Who saved it, or null when that isn't known. */
  changedBy: string | null;
  /** The owner portal's Earnings page, where payouts are set up. */
  earningsUrl: string;
}

/**
 * owner.payout_details_changed: to every Owner of the account (Managers
 * see no money) after an Owner changed where its pay goes, so a change
 * nobody there made is caught before the next payout. Email only.
 */
export function payoutDetailsChangedEmail(d: OwnerPayoutDetailsChanged): Built {
  const by = d.changedBy ? ` by ${d.changedBy}` : "";
  return {
    email: {
      subject: `Payout details changed: ${d.accountName}`,
      previewText: `If this wasn't you, call KOS Yachts at ${KOS_CONTACT_PHONE}.`,
      layout: "brand",
      greeting: hi(d.ownerName),
      blocks: [
        {
          kind: "paragraph",
          text: ["How ", strong(d.accountName), ` is paid was changed on ${d.when}${by}.`],
        },
        {
          kind: "rows",
          title: "What changed",
          rows: d.changes.map((c) => ({ label: c.label, value: `${c.now} (was ${c.was})` })),
        },
        {
          kind: "paragraph",
          text: "KOS Yachts checks a new Zelle or bank before paying it, so payouts wait until then.",
        },
        // The footer gives the number (owner mail says it once).
        { kind: "paragraph", text: [strong("If this wasn't you, call KOS Yachts right away.")] },
        { kind: "action", label: "See how you're paid", url: d.earningsUrl },
        {
          kind: "note",
          text: "Every owner on the account gets this email when an owner changes the payout details in the portal.",
        },
      ],
      signOff: null,
      footer: "contact",
    },
    sms: `KOS Yachts: how ${d.accountName} is paid was changed. If this wasn't you, call us at ${KOS_CONTACT_PHONE}.`,
  };
}
