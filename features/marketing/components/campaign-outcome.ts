import { clicksCounted } from "@/features/marketing/domain/campaign-results";
import type {
  Campaign,
  CampaignBookings,
  CampaignResults,
} from "@/features/marketing/marketing.types";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents } from "@/shared/money/cents";
import { people, teamTime } from "./screen-words";

/** What came of a campaign that's scheduled or sent, in words and in bars. Pure. */

export type Outcome = Pick<
  Campaign,
  "status" | "scheduledAt" | "sentAt" | "recipientCount" | "results" | "offer" | "resendBroadcastId"
>;

/** Resend is asked for results for this long after a campaign went. */
const ASKED_FOR_DAYS = 30;

const number = (n: number) => n.toLocaleString("en-US");

/** Whether results may still come for a campaign that has none. */
function stillComing(c: Outcome, now: Date): boolean {
  return c.sentAt !== null && now.getTime() - c.sentAt.getTime() < ASKED_FOR_DAYS * 86_400_000;
}

/** A scheduled campaign, on its own page and on the Overview: "Goes out Sat, Dec 26, 10:00 AM ET to about 1,204 people." */
export function scheduleSentence(
  c: Pick<Outcome, "scheduledAt" | "recipientCount" | "resendBroadcastId">,
  now: Date
): string {
  if (c.scheduledAt === null || c.resendBroadcastId === null) {
    return "We don't know if this will go out.";
  }
  const who = c.recipientCount === null ? null : people(c.recipientCount);
  if (c.scheduledAt <= now) {
    return `Going out now${who ? ` to ${who}` : ""}. It shows as sent within the hour.`;
  }
  return `Goes out ${teamTime(c.scheduledAt, now)}${who ? ` to about ${who}` : ""}.`;
}

/** "9 trips booked with HOLIDAY, worth $38,400.": the page's one large sentence. */
export function outcomeSentence(c: Outcome, bookings: CampaignBookings | null, now: Date): string {
  if (c.status === "SCHEDULED") return scheduleSentence(c, now);
  if (c.resendBroadcastId === null) return "We don't know if this went out.";
  const code = bookings && c.offer ? c.offer.code : null;
  if (bookings && code && bookings.trips > 0) {
    const worth =
      bookings.bookedCents === null
        ? ""
        : `, worth ${formatCents(bookings.bookedCents, { showZeroCents: false })}`;
    return `${plural(bookings.trips, "trip")} booked with ${code}${worth}.`;
  }
  const none = code ? `No trips booked with ${code} yet. ` : "";
  const r = c.results;
  if (r === null) {
    const who = c.recipientCount === null ? "" : ` to ${people(c.recipientCount)}`;
    const soon = stillComing(c, now) ? " The results come in within the hour." : "";
    return `${none}Sent${who}.${soon}`;
  }
  if (clicksCounted(r) && r.clicked > 0) return `${none}${people(r.clicked)} clicked.`;
  return `${none}Delivered to ${people(r.delivered)}.`;
}

export interface OutcomeBar {
  label: string;
  /** "1,188 of 1,204 people", "About 412 (35%)", "Not counted yet" */
  words: string;
  /** How much of the row is filled, 0 to 100. */
  percent: number;
  tone: "email" | "booked";
}

/** "8%", or "under 1%" for a few out of many. */
function share(n: number, of: number): string {
  const percent = of > 0 ? (n / of) * 100 : 0;
  return percent > 0 && percent < 1 ? "under 1%" : `${Math.round(percent)}%`;
}

function deliveredWords(r: CampaignResults, recipients: number | null): string {
  return recipients !== null && r.delivered <= recipients
    ? `${number(r.delivered)} of ${people(recipients)}`
    : people(r.delivered);
}

/**
 * Delivered, opened, clicked and, with an offer, booked: all against the people it went to, so
 * the bars compare. Every row is there from the start, so nothing jumps when results come in. One
 * Resend never answered for gets no results, so it has only the bookings.
 */
export function outcomeBars(
  c: Outcome,
  bookings: CampaignBookings | null,
  now: Date
): OutcomeBar[] {
  const r = c.results;
  const all = Math.max(c.recipientCount ?? 0, r?.delivered ?? 0, 1);
  const email = (label: string, n: number, words: string): OutcomeBar => ({
    label,
    words,
    percent: Math.min(100, (n / all) * 100),
    tone: "email",
  });

  const bars: OutcomeBar[] = [];
  if (c.resendBroadcastId === null) {
    // Nothing to measure, and nothing on its way.
  } else if (r === null) {
    const words = stillComing(c, now) ? "Not in yet" : "No results";
    bars.push(...["Delivered", "Opened", "Clicked"].map((label) => email(label, 0, words)));
  } else if (clicksCounted(r)) {
    bars.push(
      email("Delivered", r.delivered, deliveredWords(r, c.recipientCount)),
      email("Opened", r.opened, `About ${number(r.opened)} (${share(r.opened, r.delivered)})`),
      email("Clicked", r.clicked, `${number(r.clicked)} (${share(r.clicked, r.delivered)})`)
    );
  } else {
    bars.push(
      email("Delivered", r.delivered, deliveredWords(r, c.recipientCount)),
      email("Opened", 0, "Not counted yet"),
      email("Clicked", 0, "Not counted yet")
    );
  }
  if (bookings && c.offer) {
    bars.push({
      ...email(`Booked with ${c.offer.code}`, bookings.trips, plural(bookings.trips, "trip")),
      tone: "booked",
    });
  }
  return bars;
}

/** What to know about the numbers: why some aren't counted, and whose the trips are. */
export function outcomeNotes(c: Outcome, bookings: CampaignBookings | null): string[] {
  const notes: string[] = [];
  const r = c.results;
  if (r && !clicksCounted(r)) {
    notes.push(
      "Opens and clicks aren't counted yet: tracking looks switched off for our sending address. Switch it on in Resend, the email service, and it counts them from the next campaign on."
    );
  } else if (r) {
    notes.push("Opens are a rough guide: some mail apps open every email by themselves.");
  }
  if (bookings && c.offer) {
    const { code } = c.offer;
    notes.push(
      bookings.campaigns > 1
        ? `${code} went out in ${bookings.campaigns} campaigns, so its trips count for all of them.`
        : `Every trip booked with ${code} counts, however the guest got the code.`
    );
  }
  return notes;
}
