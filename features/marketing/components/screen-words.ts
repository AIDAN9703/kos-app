import { formatInTimeZone } from "date-fns-tz";
import {
  UNCONFIRMED_SCHEDULE,
  type CampaignSender,
} from "@/features/marketing/domain/campaign-words";
import type {
  Campaign,
  CampaignListItem,
  MarketingContactRow,
} from "@/features/marketing/marketing.types";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { dayWords } from "@/shared/domain/when-words";

/**
 * The lines the Marketing screens say (Campaigns, a campaign, Mailing list),
 * kept apart from the components so they can be tested. Days and times are
 * the team's (UI-GUIDE, Text): "Wed, Oct 28", with the year only when it
 * isn't this one, the same on the server and in the browser. Pure.
 */

/** "Wed, Oct 28", or "Fri, Jan 1, 2027" in another year, on the team's calendar. */
export function teamDay(at: Date, now: Date = new Date()): string {
  return dayWords(at, TEAM_TIMEZONE, now);
}

/** "Wed, Oct 28, 9:00 AM ET": when a campaign went or goes out. */
export function teamTime(at: Date, now: Date = new Date()): string {
  return `${teamDay(at, now)}, ${formatInTimeZone(at, TEAM_TIMEZONE, "h:mm a")} ET`;
}

/** "1 person", "4,790 people". */
export function people(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`;
}

/** "1 contact", "1,204 contacts". */
export function contacts(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "contact" : "contacts"}`;
}

type CampaignTimes = Pick<CampaignListItem, "status" | "scheduledAt" | "sentAt" | "updatedAt">;

/** The day a campaign's row shows: when it went, when it goes, or when a draft was last changed. */
export function campaignRowDate(c: CampaignTimes): Date | null {
  if (c.status === "SENT") return c.sentAt ?? c.scheduledAt;
  if (c.status === "SCHEDULED") return c.scheduledAt;
  return c.updatedAt;
}

/**
 * A sent or scheduled campaign's line: "Sent Wed, Oct 28, 9:00 AM ET to
 * 4,790 people · Everyone". The status is the stored one: the hourly job
 * moves a schedule to Sent once Resend says it went.
 */
export function outcomeLine(
  c: CampaignTimes,
  recipients: number,
  listName: string,
  now: Date = new Date()
): string {
  const to = ` to ${people(recipients)} · ${listName}`;
  if (c.status === "SCHEDULED" && c.scheduledAt) {
    return `Scheduled for ${teamTime(c.scheduledAt, now)}${to}`;
  }
  return `Sent ${teamTime(c.sentAt ?? c.scheduledAt ?? c.updatedAt, now)}${to}`;
}

/** "Sent by Robin" or "Scheduled by Robin", from the history log; null when nobody is known. */
export function senderLine(sentBy: CampaignSender | null): string | null {
  const name = sentBy?.name?.trim();
  if (!sentBy || !name) return null;
  return `${sentBy.how === "sent" ? "Sent" : "Scheduled"} by ${name}`;
}

/** A schedule the email service confirmed: it has a broadcast, which can be cancelled. */
export function scheduleConfirmed(c: Pick<Campaign, "status" | "resendBroadcastId">): boolean {
  return c.status === "SCHEDULED" && c.resendBroadcastId !== null;
}

/**
 * The line under a schedule, when there is one: that the email service never
 * confirmed it (UNCONFIRMED_SCHEDULE: nothing will ever move it), or that its
 * time has passed before the hourly check has seen it go.
 */
export function scheduleNote(
  c: Pick<Campaign, "status" | "scheduledAt" | "resendBroadcastId">,
  now: Date = new Date()
): string | null {
  if (c.status !== "SCHEDULED") return null;
  if (!scheduleConfirmed(c)) return UNCONFIRMED_SCHEDULE;
  if (!c.scheduledAt || c.scheduledAt.getTime() > now.getTime()) return null;
  return "Its time has passed. It shows as sent once the hourly check sees it go out.";
}

/** "Checked 4,790, 3 newly unsubscribed": the Mailing list's Check unsubscribes, done. */
export function checkResultLine(checked: number, newlyUnsubscribed: number): string {
  const newly =
    newlyUnsubscribed === 0
      ? "no new unsubscribes"
      : `${newlyUnsubscribed.toLocaleString("en-US")} newly unsubscribed`;
  return `Checked ${checked.toLocaleString("en-US")}, ${newly}`;
}

/**
 * Check unsubscribes' button while it runs: "Checking…", then "Checking…
 * 1,200" once the first contacts are read (a call reads for up to about 20
 * seconds, and "Checking… 0" looks stuck).
 */
export function checkingLabel(checked: number): string {
  return checked > 0 ? `Checking… ${checked.toLocaleString("en-US")}` : "Checking…";
}

/** A check that stopped part way: what it found so far, then why ("The email service is busy. …"). */
export function checkStoppedLine(
  checked: number,
  newlyUnsubscribed: number,
  error: string
): string {
  return `${checkResultLine(checked, newlyUnsubscribed)}, then stopped. ${error}`;
}

/**
 * Why the Sync button left contacts waiting: "The email service refused it
 * (ro…@example.com)." The address is masked; the service's own message
 * stays in the server log.
 */
export function refusedWords(waiting: number, firstRefused: string | null): string {
  if (waiting === 1) {
    return `The email service refused it${firstRefused ? ` (${firstRefused})` : ""}.`;
  }
  return `The email service refused them${firstRefused ? `, starting with ${firstRefused}` : ""}.`;
}

/** Contact changes still to sync before a send, other than unsubscribes (those block it). */
export function newContactsLine(waiting: number): string {
  const n = waiting.toLocaleString("en-US");
  return waiting === 1
    ? "1 new or changed contact hasn't synced yet. If it's new, it won't get this unless you sync first."
    : `${n} new or changed contacts haven't synced yet. New ones won't get this unless you sync first.`;
}

/**
 * When and how they agreed (rule 14.2), in a line: "Wed, Oct 22 · Signed the
 * waiver". For someone who unsubscribed since, when they did.
 */
export function consentLine(
  c: Pick<MarketingContactRow, "status" | "consentAt" | "consentHow" | "unsubscribedAt">,
  now: Date = new Date()
): string {
  if (c.status === "UNSUBSCRIBED") {
    return c.unsubscribedAt ? `Unsubscribed ${teamDay(c.unsubscribedAt, now)}` : "—";
  }
  if (!c.consentAt) return "—";
  const how = c.consentHow
    ?.replace(/^import:[^:]*:\s*/, "")
    .replace(/^legacy:/, "From the old list: ");
  return [teamDay(c.consentAt, now), how].filter(Boolean).join(" · ");
}
