import {
  campaignHealth,
  clicksCounted,
  shareWords,
  smallShareWords,
} from "@/features/marketing/domain/campaign-results";
import type {
  Campaign,
  CampaignBookings,
  CampaignListItem,
  CampaignResults,
} from "@/features/marketing/marketing.types";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { timeWords } from "@/shared/domain/when-words";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents } from "@/shared/money/cents";
import { teamDay, teamTime } from "./screen-words";

/** What a scheduled or sent campaign's page says: its figures, and its deliverability. Pure. */

export type Outcome = Pick<Campaign, "sentAt" | "recipientCount" | "results" | "offer">;

/** Resend is asked for results for this long after a campaign went. */
const ASKED_FOR_DAYS = 30;

const number = (n: number) => n.toLocaleString("en-US");

/** Whether results may still come for a campaign that has none. */
function stillComing(c: Pick<Outcome, "sentAt">, now: Date): boolean {
  return c.sentAt !== null && now.getTime() - c.sentAt.getTime() < ASKED_FOR_DAYS * 86_400_000;
}

/** When the next campaign goes, on the Overview: "Scheduled for Sat, Dec 26, 10:00 AM ET. About 1,204 recipients." */
export function scheduleSentence(
  c: Pick<CampaignListItem, "scheduledAt" | "recipientCount" | "resendBroadcastId">,
  now: Date
): string {
  if (c.scheduledAt === null || c.resendBroadcastId === null) {
    return "This schedule isn't confirmed.";
  }
  const who = c.recipientCount === null ? null : plural(c.recipientCount, "recipient");
  if (c.scheduledAt <= now) {
    return `Sending now${who ? ` to ${who}` : ""}. It shows as sent within the hour.`;
  }
  return `Scheduled for ${teamTime(c.scheduledAt, now)}.${who ? ` About ${who}.` : ""}`;
}

/** One figure across the top of a campaign's page. */
export interface CampaignFigure {
  label: string;
  /** Null: there is no number, and `line` says why. */
  value: string | null;
  line: string;
  /** How much of the gold bar is filled, 0 to 100. No bar without it. */
  percent?: number;
}

/** When a scheduled campaign goes, and to about how many. */
export function scheduledFigures(
  c: Pick<Campaign, "scheduledAt" | "recipientCount">,
  now: Date
): CampaignFigure[] {
  const at = c.scheduledAt;
  const sending = at !== null && at <= now;
  return [
    {
      label: "Scheduled for",
      value: at && teamDay(at, now),
      line: at ? `${timeWords(at, TEAM_TIMEZONE)} ET${sending ? ", sending now" : ""}` : "No time",
    },
    {
      label: "Estimated recipients",
      value: c.recipientCount === null ? null : number(c.recipientCount),
      line: "Counted when scheduled",
    },
  ];
}

/** Delivered, open rate and click rate: Resend's numbers, or why there are none. */
function emailFigures(c: Outcome, now: Date): CampaignFigure[] {
  const r = c.results;
  if (r === null) {
    const line = stillComing(c, now) ? "Pending" : "No results";
    return ["Delivered", "Open rate", "Click rate"].map((label) => ({
      label,
      value: null,
      line,
      percent: 0,
    }));
  }
  const sentTo = Math.max(c.recipientCount ?? 0, r.delivered, 1);
  // More delivered than were counted at the send: someone joined the list in between.
  const all = c.recipientCount !== null && r.delivered <= c.recipientCount;
  const rate = (label: string, n: number, did: string): CampaignFigure =>
    clicksCounted(r)
      ? {
          label,
          value: shareWords(n, r.delivered),
          line: `${number(n)} ${did}`,
          percent: r.delivered > 0 ? Math.min(100, (n / r.delivered) * 100) : 0,
        }
      : { label, value: null, line: "Tracking is off", percent: 0 };
  return [
    {
      label: "Delivered",
      value: number(r.delivered),
      line: all ? `of ${plural(c.recipientCount ?? 0, "recipient")}` : "recipients",
      percent: (r.delivered / sentTo) * 100,
    },
    rate("Open rate", r.opened, "opened"),
    rate("Click rate", r.clicked, "clicked"),
  ];
}

/** "$38,400", for whoever may see it and once there's a trip. */
function bookedWorth({ trips, bookedCents }: CampaignBookings): string | null {
  return trips > 0 && bookedCents !== null
    ? formatCents(bookedCents, { showZeroCents: false })
    : null;
}

/** "9 bookings, $38,400": what came of a campaign that has no figures. */
export function bookingsWords(bookings: CampaignBookings): string {
  return [plural(bookings.trips, "booking"), bookedWorth(bookings)].filter(Boolean).join(", ");
}

/** Trips booked with the campaign's code, and what they're worth. No bar: they're no share of the emails. */
function bookingsFigure(c: Outcome, bookings: CampaignBookings | null): CampaignFigure {
  if (bookings === null || c.offer === null) {
    return { label: "Bookings", value: null, line: "No offer" };
  }
  const worth = bookedWorth(bookings);
  return {
    label: "Bookings",
    value: number(bookings.trips),
    line: `${worth ? `${worth} ` : ""}with ${c.offer.code}`,
  };
}

/**
 * What came of a sent campaign. Every figure is there from the start, so nothing jumps when the
 * results come in.
 */
export function outcomeFigures(
  c: Outcome,
  bookings: CampaignBookings | null,
  now: Date
): CampaignFigure[] {
  return [...emailFigures(c, now), bookingsFigure(c, bookings)];
}

/** What to know about the figures: why some aren't there, and whose the bookings are. */
export function outcomeNotes(c: Outcome, bookings: CampaignBookings | null, now: Date): string[] {
  const notes: string[] = [];
  const r = c.results;
  if (r && !clicksCounted(r)) {
    notes.push(
      "Open and click tracking is off for the sending domain. Turn it on in Resend, the email service, to track future campaigns."
    );
  } else if (r) {
    notes.push("Open rates are approximate. Some mail apps load images automatically.");
  } else if (stillComing(c, now)) {
    notes.push("Results arrive within the hour.");
  }
  if (bookings && c.offer) {
    const { code } = c.offer;
    notes.push(
      bookings.campaigns > 1
        ? `${code} is in ${bookings.campaigns} campaigns, and its bookings count toward each.`
        : `Bookings include every trip booked with ${code}.`
    );
  }
  return notes;
}

/** A row of Deliverability: "Bounced", "70", "7.9%", High. */
export interface DeliverabilityRow {
  label: string;
  count: string;
  share: string;
  high: boolean;
}

export function deliverabilityRows(r: CampaignResults): DeliverabilityRow[] {
  const { bounced, spam, unsubscribed } = campaignHealth(r);
  const row = (label: string, n: number, of: number, health: typeof spam): DeliverabilityRow => ({
    label,
    count: number(n),
    share: smallShareWords(n, of),
    high: health === "TOO_MANY",
  });
  return [
    row("Bounced", r.bounced, r.delivered + r.bounced, bounced),
    row("Spam complaints", r.complained, r.delivered, spam),
    row("Unsubscribed", r.unsubscribed, r.delivered, unsubscribed),
  ];
}

/** What stops KOS's email from arriving, and what to do about it. Null when nothing does. */
export function deliverabilityWarning(
  r: CampaignResults
): { title: string; lines: string[] } | null {
  const health = campaignHealth(r);
  const spam = health.spam === "TOO_MANY";
  const bounced = health.bounced === "TOO_MANY";
  if (!spam && !bounced) return null;
  const lines: string[] = [];
  if (spam) {
    lines.push(
      `${r.delivered > 0 ? `${number(r.complained)} of ${plural(r.delivered, "recipient")}` : plural(r.complained, "recipient")} marked this email as spam, so future emails may land in spam folders. Those contacts are unsubscribed. Send less often, and only to contacts who know KOS.`
    );
  }
  if (bounced) {
    lines.push(
      `${plural(r.bounced, "email")} bounced. Addresses that bounced permanently are unsubscribed. Exclude older lists from the next campaign.`
    );
  }
  return {
    title: spam
      ? bounced
        ? "High spam complaints and bounces"
        : "High spam complaints"
      : "High bounce rate",
    lines,
  };
}
