import { formatInTimeZone } from "date-fns-tz";
import {
  UNCONFIRMED_SCHEDULE,
  type CampaignSender,
} from "@/features/marketing/domain/campaign-words";
import type { WhyNotMailed } from "@/features/marketing/domain/mailable";
import {
  SKIP_REASONS,
  type FilePeople,
  type ImportMode,
  type SkipReason,
} from "@/features/marketing/lib/import-file";
import type {
  AddPersonOutcome,
  Campaign,
  CampaignListItem,
  ImportOutcome,
  ImportPreview,
  MailingListCount,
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
 * Check unsubscribes while it runs: "Checking…", then "Checking…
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

/** Contact changes still to sync before a send, other than people coming off (those block it). */
export function newContactsLine(waiting: number): string {
  const n = waiting.toLocaleString("en-US");
  return waiting === 1
    ? "1 new or changed contact hasn't synced yet. If it's new, it won't get this unless you sync first."
    : `${n} new or changed contacts haven't synced yet. New ones won't get this unless you sync first.`;
}

/** How someone said yes to marketing email, for the places the app records. */
const YES_PLACES: Readonly<Record<string, string>> = {
  booking_form: "Booking form",
  contact_form: "Contact form",
  profile: "Their profile",
  "profile settings": "Their profile",
  "news form": "News page",
  account: "When they signed up",
};

/**
 * How someone agreed (the consent record's source), in the team's words: an
 * older import's own words without its list tag, "From the old list:
 * Accounts", "Booking form". Null when there's nothing on record.
 */
export function consentHowWords(source: string | null): string | null {
  const how = source?.trim();
  if (!how) return null;
  if (how.startsWith("import:")) return how.replace(/^import:[^:]*:?\s*/, "") || null;
  if (how.startsWith("legacy:")) return `From the old list: ${how.slice("legacy:".length)}`;
  if (how.startsWith("staff:")) return "By staff";
  return YES_PLACES[how] ?? how.replace(/_/g, " ");
}

/**
 * The Mailing list's Since: the day they said yes and how ("Thu, Oct 22 ·
 * Booking form"), or, with no yes on record, which nobody needs, the day KOS
 * first had them. For someone who unsubscribed, when they did.
 */
export function sinceLine(
  c: Pick<
    MarketingContactRow,
    "status" | "consentAt" | "consentHow" | "unsubscribedAt" | "createdAt"
  >,
  now: Date = new Date()
): string {
  if (c.status === "UNSUBSCRIBED") {
    return c.unsubscribedAt ? `Unsubscribed ${teamDay(c.unsubscribedAt, now)}` : "Unsubscribed";
  }
  if (!c.consentAt) return teamDay(c.createdAt, now);
  return [teamDay(c.consentAt, now), consentHowWords(c.consentHow)].filter(Boolean).join(" · ");
}

/** The Mailing list's filter, a list: "Boat show · 1,204 subscribed", or "· 212 unsubscribed" when nobody is left on it. */
export function listOptionLabel(l: MailingListCount): string {
  const n =
    l.subscribed > 0 || l.unsubscribed === 0
      ? `${l.subscribed.toLocaleString("en-US")} subscribed`
      : `${l.unsubscribed.toLocaleString("en-US")} unsubscribed`;
  return `${l.label} · ${n}`;
}

/* ── Add people ─────────────────────────────────────────────────────── */

const SKIP_WORDS: Readonly<Record<SkipReason, string>> = {
  noEmail: "with no email",
  broken: "with a broken address",
  throwaway: "with a throwaway or spam address",
  bookingSite: "with a booking site's address",
  minor: "under 18",
  askedOut: "marked unsubscribed or not to be emailed",
  notMarkedOut: "not marked as unsubscribed",
  repeat: "repeated in the file",
};

/** The people in a file the rule left out: "6 work with KOS or have a deactivated login, so they weren't added." */
function leftOutLine(leftOut: number): string | null {
  if (leftOut === 0) return null;
  const who =
    leftOut === 1
      ? "works with KOS or has a deactivated login"
      : "work with KOS or have a deactivated login";
  return `${leftOut.toLocaleString("en-US")} ${who}, so they weren't added.`;
}

/** One count of what a file will do: "4,102 new people to add", and under it why, when there's a why. */
export interface PreviewCount {
  n: number;
  words: string;
  why?: string;
}

/** The rows of a file KOS passes over, and why: 27 "rows skipped", "12 with no email, 15 repeated in the file". */
export function skippedCount(skipped: Record<SkipReason, number>): PreviewCount | null {
  const why = SKIP_REASONS.filter((r) => skipped[r] > 0);
  const n = why.reduce((sum, r) => sum + skipped[r], 0);
  if (n === 0) return null;
  return {
    n,
    words: `${n === 1 ? "row" : "rows"} skipped`,
    why: why.map((r) => `${skipped[r].toLocaleString("en-US")} ${SKIP_WORDS[r]}`).join(", "),
  };
}

/** What a file will do, before anything is saved: a count to a line, what the button does first. */
export function filePreviewCounts(
  mode: ImportMode,
  file: Pick<FilePeople, "people" | "skipped">,
  would: ImportPreview
): PreviewCount[] {
  const { unchanged, leftOut } = would;
  const changing = file.people.length - unchanged - leftOut;
  const adding = mode === "ADD";
  const noun = changing === 1 ? "person" : "people";
  const skipped = skippedCount(file.skipped);
  return [
    { n: changing, words: adding ? `new ${noun} to add` : `${noun} to unsubscribe` },
    ...(unchanged > 0
      ? [{ n: unchanged, words: adding ? "already in KOS, not changed" : "already unsubscribed" }]
      : []),
    ...(leftOut > 0
      ? [
          {
            n: leftOut,
            words: "not added",
            why: "They work with KOS, or their login is deactivated",
          },
        ]
      : []),
    ...(skipped ? [skipped] : []),
  ];
}

/** A file to add that marks people as unsubscribed: how to have KOS keep that too. Null when it marks none. */
export function keepTheirNoLine(
  mode: ImportMode,
  file: Pick<FilePeople, "skipped">
): string | null {
  if (mode !== "ADD" || file.skipped.askedOut === 0) return null;
  return "To unsubscribe the marked ones in KOS too, add this file again with the box ticked.";
}

/** "4,817 rows read from this file.": a number to check against the spreadsheet. */
export function rowsReadLine(rows: number): string {
  return `${rows.toLocaleString("en-US")} ${rows === 1 ? "row" : "rows"} read from this file.`;
}

/** How many of a file's unreadable addresses are written out. */
const UNREAD_SHOWN = 5;

/**
 * The addresses KOS couldn't read in a file of people who asked not to be
 * emailed, as the file has them, so staff find each one: "KOS couldn't read 2
 * addresses: john smith@…; jane. doe@…. Fix them in the file, then add it
 * again." Null when it read them all. Adding a file twice does no harm.
 */
export function toCheckLine(toCheck: string[]): string | null {
  const n = toCheck.length;
  if (n === 0) return null;
  const shown = toCheck.slice(0, UNREAD_SHOWN);
  if (n > UNREAD_SHOWN) shown.push(`and ${(n - UNREAD_SHOWN).toLocaleString("en-US")} more`);
  const one = n === 1;
  return `KOS couldn't read ${n.toLocaleString("en-US")} ${one ? "address" : "addresses"}: ${shown.join("; ")}. Fix ${one ? "it" : "them"} in the file, then add it again.`;
}

/** What a file did: "4,102 people added to Boat show. 688 were already in KOS." */
export function fileDoneLine(mode: ImportMode, list: string, did: ImportOutcome): string {
  const n = did.unchanged.toLocaleString("en-US");
  const was = did.unchanged === 1 ? "was" : "were";
  const lines =
    mode === "ADD"
      ? [
          did.changed > 0 ? `${people(did.changed)} added to ${list}.` : "Nobody new to add.",
          did.unchanged > 0 && `${n} ${was} already in KOS and stayed as they were.`,
          leftOutLine(did.leftOut),
        ]
      : [
          did.changed > 0 ? `${people(did.changed)} unsubscribed.` : "Nobody left to unsubscribe.",
          did.unchanged > 0 && `${n} already ${was}.`,
        ];
  return lines.filter(Boolean).join(" ");
}

/** A file that stopped part way: how far it got, and why. */
export function fileStoppedLine(sent: number, inFile: number, error: string): string {
  if (sent === 0) return `${error} Nothing was saved yet.`;
  return `It stopped at ${sent.toLocaleString("en-US")} of ${people(inFile)}. ${error} Carry on picks up from there.`;
}

const LEFT_OUT: Readonly<Record<WhyNotMailed, string>> = {
  NO_EMAIL: "they have no email address on file",
  NOT_A_TEST_ADDRESS: "only test addresses get it here",
  UNSUBSCRIBED: "they unsubscribed",
  BOOKING_SITE_ADDRESS: "their address is a booking site's",
  BROKERS_CLIENT: "they're a broker's own client",
  DEACTIVATED: "their login is deactivated",
  WORKS_WITH_KOS: "they work with KOS. They can switch News on in their profile",
};

/** One person who wasn't added, and why. */
export function notAddedLine(
  o: Exclude<AddPersonOutcome, { result: "ADDED" }>,
  now: Date = new Date()
): string {
  switch (o.result) {
    case "ALREADY_ON":
      return "They're already on the list.";
    case "UNSUBSCRIBED":
      return `They unsubscribed${o.at ? ` on ${teamDay(o.at, now)}` : ""}. Only they can sign up again.`;
    case "LEFT_OUT":
      return `They're in KOS, but don't get marketing email: ${LEFT_OUT[o.whyNot]}.`;
  }
}
