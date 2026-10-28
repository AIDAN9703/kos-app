import {
  KOS_CONTACT_PHONE,
  strong,
  type DraftBlock,
  type DraftRow,
  type EmailAttachment,
  type EmailDraft,
  type Inline,
} from "./draft";
import { hi } from "./format";
import type { Built } from "./guest";
import { calendarFile } from "./ics";
import type { TemplateData } from "./index";

/**
 * The captain's messages (PORTALS 10.1 row 25): the trip sheet when they're
 * put on a boat, with a calendar invite, and a reminder the day before. One
 * boat each: a captain runs one boat of a party. Pure.
 */

/** One trip boat, as its captain reads it. Plain JSON (it's stored on the message row). */
export interface CaptainTripSheet {
  tripRef: string;
  tripBoatId: string;
  captainName: string;
  boatName: string;
  /** ISO times, for the calendar invite. */
  startsAt: string;
  endsAt: string;
  /** The boat's times in the trip's zone, worded: "Sun, Nov 8 · 1:00 PM – 7:00 PM EST". */
  localWhen: string;
  /** Where the boat is (boat.dock_info). */
  dock: string | null;
  /** Where the guests board, when it isn't the dock (trip_boat.pickup_location). */
  pickup: string | null;
  guestCount: number;
  /** The lead guest. */
  guestName: string;
  occasion: string | null;
  /** What the guest asked for (trip.guest_notes). Staff notes stay with staff. */
  guestNotes: string | null;
  /** Reserved or Confirmed: the guest has booked. */
  booked: boolean;
}

/** Where to meet: the pickup, else the dock. */
const meetAt = (s: CaptainTripSheet) => s.pickup ?? s.dock;

function sheetRows(s: CaptainTripSheet): DraftRow[] {
  const rows: DraftRow[] = [
    { label: "Trip", value: s.tripRef },
    { label: "Yacht", value: s.boatName },
    { label: "When", value: s.localWhen },
  ];
  if (s.dock) rows.push({ label: "Dock", value: s.dock });
  if (s.pickup) rows.push({ label: "Pickup", value: s.pickup });
  if (!s.dock && !s.pickup) rows.push({ label: "Where", value: "We'll confirm it with you" });
  rows.push({ label: "Guests", value: String(s.guestCount) });
  rows.push({ label: "Lead guest", value: s.guestName });
  if (s.occasion) rows.push({ label: "Occasion", value: s.occasion });
  return rows;
}

const NOT_BOOKED =
  "The guest hasn't booked yet. Keep the time free: if the trip goes ahead, we'll remind you the day before.";

function captainEmail(
  s: CaptainTripSheet,
  subject: string,
  previewText: string,
  lead: Inline,
  extra: { notBooked: boolean; closing: string | null; attachments?: EmailAttachment[] }
): EmailDraft {
  const blocks: (DraftBlock | null)[] = [
    { kind: "paragraph", text: lead },
    extra.notBooked ? { kind: "callout", title: "Not booked yet", text: NOT_BOOKED } : null,
    { kind: "rows", title: "Trip sheet", rows: sheetRows(s) },
    s.guestNotes ? { kind: "list", title: "Notes from the guest", items: [s.guestNotes] } : null,
    extra.closing ? { kind: "paragraph", text: extra.closing } : null,
  ];
  return {
    subject,
    previewText,
    layout: "brand",
    greeting: hi(s.captainName),
    blocks: blocks.filter((b): b is DraftBlock => b !== null),
    signOff: "Thank you,",
    footer: "contact",
    ...(extra.attachments ? { attachments: extra.attachments } : {}),
  };
}

/** The trip as one calendar event, on the captain's calendar. */
function invite(s: CaptainTripSheet, issuedAt: string): EmailAttachment {
  const description = [
    `${s.tripRef} · ${s.boatName}`,
    `${s.guestCount} guests · lead guest ${s.guestName}`,
    s.occasion ? `Occasion: ${s.occasion}` : null,
    s.dock ? `Dock: ${s.dock}` : null,
    s.pickup ? `Pickup: ${s.pickup}` : null,
    s.guestNotes ? `Notes from the guest: ${s.guestNotes}` : null,
    s.booked ? null : "Not booked yet.",
    `KOS Yachts: ${KOS_CONTACT_PHONE}`,
  ].filter((l): l is string => l !== null);
  return {
    filename: `${s.tripRef}.ics`,
    contentType: "text/calendar; charset=utf-8; method=PUBLISH",
    content: calendarFile({
      uid: `${s.tripBoatId}@kosyachts.com`,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      issuedAt,
      summary: `${s.tripRef} · ${s.boatName} (captain)`,
      location: meetAt(s),
      description: description.join("\n"),
      tentative: !s.booked,
    }),
  };
}

/** The text's "Pickup: …. 14 guests." part. */
const smsWhere = (s: CaptainTripSheet) =>
  `Meet at: ${meetAt(s) ?? "we'll confirm it"}. ${s.guestCount} guests.`;

export const captainTemplates = {
  "captain.trip_assigned": ({ sheet, issuedAt }: TemplateData["captain.trip_assigned"]): Built => ({
    email: captainEmail(
      sheet,
      `Trip sheet — ${sheet.tripRef}, ${sheet.boatName}`,
      `You're the captain on ${sheet.boatName}, ${sheet.localWhen}.`,
      ["You're the captain for ", strong(sheet.tripRef), " on ", strong(sheet.boatName), "."],
      {
        notBooked: !sheet.booked,
        closing: "The calendar invite is attached.",
        attachments: [invite(sheet, issuedAt)],
      }
    ),
    sms:
      `KOS Yachts: you're the captain for ${sheet.tripRef} on ${sheet.boatName}, ${sheet.localWhen}. ` +
      `${smsWhere(sheet)}${sheet.booked ? "" : " Not booked yet."} The trip sheet is in your email.`,
  }),

  "captain.trip_tomorrow": ({ sheet }: TemplateData["captain.trip_tomorrow"]): Built => ({
    email: captainEmail(
      sheet,
      `Tomorrow — ${sheet.tripRef}, ${sheet.boatName}`,
      `You're the captain on ${sheet.boatName} tomorrow, ${sheet.localWhen}.`,
      [
        "A reminder: you're the captain for ",
        strong(sheet.tripRef),
        " on ",
        strong(sheet.boatName),
        " tomorrow.",
      ],
      { notBooked: false, closing: null }
    ),
    sms:
      `KOS Yachts: tomorrow you're the captain for ${sheet.tripRef} on ${sheet.boatName}, ` +
      `${sheet.localWhen}. ${smsWhere(sheet)}`,
  }),

  /** The trip was cancelled, or the captain's boat taken off it or given another captain (wave 2's leftover). */
  "captain.trip_cancelled": ({ sheet, why }: TemplateData["captain.trip_cancelled"]): Built => {
    const what =
      why === "CANCELLED" ? "is cancelled" : "no longer needs you as its captain";
    return {
      email: captainEmail(
        sheet,
        `Off — ${sheet.tripRef}, ${sheet.boatName}`,
        `${sheet.tripRef} on ${sheet.boatName}, ${sheet.localWhen}, ${what}.`,
        [strong(sheet.tripRef), " on ", strong(sheet.boatName), ` ${what}. Your time is free again.`],
        { notBooked: false, closing: "Delete the calendar invite we sent for it." }
      ),
      sms: `KOS Yachts: ${sheet.tripRef} on ${sheet.boatName}, ${sheet.localWhen}, ${what}. Your time is free again.`,
    };
  },
} satisfies {
  [K in keyof TemplateData as K extends `captain.${string}` ? K : never]: (
    d: TemplateData[K]
  ) => Built;
};
