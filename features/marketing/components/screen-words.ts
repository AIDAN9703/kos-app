import { formatInTimeZone } from "date-fns-tz";
import { UNCONFIRMED_SCHEDULE } from "@/features/marketing/domain/campaign-words";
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
  MailingListCount,
  MarketingContactRow,
} from "@/features/marketing/marketing.types";
import type { ListStatus } from "@/features/marketing/queries/contacts.reads";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { dayWords, localDayWords, timeWords } from "@/shared/domain/when-words";
import { plural } from "@/shared/lib/utils/plural";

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

/** "1 contact", "1,204 contacts". */
export function contacts(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "contact" : "contacts"}`;
}

type CampaignTimes = Pick<CampaignListItem, "status" | "scheduledAt" | "sentAt" | "updatedAt">;

/**
 * When a campaign went, or goes: a send with no time has its schedule's, else its last change's.
 * The status is the stored one: the hourly job moves a schedule to Sent once Resend says it went.
 */
export function campaignTime(c: CampaignTimes): Date | null {
  return c.status === "SCHEDULED" ? c.scheduledAt : (c.sentAt ?? c.scheduledAt ?? c.updatedAt);
}

/**
 * A campaign's date in the Campaigns list, over a smaller line: "Mon, Dec 28" over "10:00 AM ET",
 * or, for a draft, "Thu, Dec 31" over "Planned".
 */
export function campaignDate(
  c: CampaignTimes & Pick<CampaignListItem, "plannedFor">,
  now: Date
): { day: string; note: string | null } {
  if (c.status === "DRAFT") {
    return c.plannedFor
      ? { day: localDayWords(c.plannedFor, now), note: "Planned" }
      : { day: "Not scheduled", note: null };
  }
  const at = campaignTime(c);
  return at
    ? { day: teamDay(at, now), note: `${timeWords(at, TEAM_TIMEZONE)} ET` }
    : { day: "—", note: null };
}

/** A schedule the email service confirmed: it has a broadcast, which can be cancelled. */
export function scheduleConfirmed(c: Pick<Campaign, "status" | "resendBroadcastId">): boolean {
  return c.status === "SCHEDULED" && c.resendBroadcastId !== null;
}

/**
 * What to check before it's sent again: the email service (Resend) never answered, so nobody
 * knows whether it's scheduled, or went out. Nothing will ever move it, and it gets no results.
 */
export function unansweredNote(c: Pick<Campaign, "status" | "resendBroadcastId">): string | null {
  if (c.status === "DRAFT" || c.resendBroadcastId !== null) return null;
  return c.status === "SCHEDULED"
    ? UNCONFIRMED_SCHEDULE
    : "Resend, the email service, never confirmed that this campaign was sent. Check Broadcasts in Resend before you duplicate it.";
}

/** What came of the welcome email: "84 sent, 5 bookings with HOLIDAY". */
export function welcomeLine(w: {
  sent: number;
  booked: number | null;
  offer: { code: string } | null;
}): string {
  if (w.sent === 0) return "None sent yet";
  const sent = `${w.sent.toLocaleString("en-US")} sent`;
  if (w.offer === null || w.booked === null) return sent;
  return `${sent}, ${plural(w.booked, "booking")} with ${w.offer.code}`;
}

/** "4,790 contacts checked, 3 newly unsubscribed": the Mailing list's Sync unsubscribes, done. */
export function checkResultLine(checked: number, newlyUnsubscribed: number): string {
  const newly =
    newlyUnsubscribed === 0
      ? "no new unsubscribes"
      : `${newlyUnsubscribed.toLocaleString("en-US")} newly unsubscribed`;
  return `${contacts(checked)} checked, ${newly}`;
}

/**
 * Sync unsubscribes while it runs: "Syncing unsubscribes…", then "Syncing
 * unsubscribes… 1,200" once the first contacts are read (a call reads for up
 * to about 20 seconds, and "… 0" looks stuck).
 */
export function checkingLabel(checked: number): string {
  const label = "Syncing unsubscribes…";
  return checked > 0 ? `${label} ${checked.toLocaleString("en-US")}` : label;
}

/** A sync that stopped part way: what it found so far, then why ("The email service is busy. …"). */
export function checkStoppedLine(
  checked: number,
  newlyUnsubscribed: number,
  error: string
): string {
  return `Sync stopped: ${checkResultLine(checked, newlyUnsubscribed)}. ${error}`;
}

/**
 * Why the Sync button left contacts waiting: "The email service rejected 1
 * contact (ro…@example.com)." The address is masked; the service's own
 * message stays in the server log.
 */
export function refusedWords(waiting: number, firstRefused: string | null): string {
  const first = waiting === 1 ? ` (${firstRefused})` : `, starting with ${firstRefused}`;
  return `The email service rejected ${contacts(waiting)}${firstRefused ? first : ""}.`;
}

/**
 * What a send would go without, other than people coming off (those block it): `missing` people of
 * its audience whom the email service doesn't have yet, or else only the `waiting` changes.
 */
export function unsyncedLine(o: { waiting: number; missing: number; scheduled: boolean }): string {
  const is = (n: number) => (n === 1 ? "isn't" : "aren't");
  const what = `${plural(o.waiting, "recent change")} ${is(o.waiting)}`;
  const who = `${contacts(o.missing)} in this audience ${is(o.missing)} synced yet`;
  if (o.scheduled) {
    return o.missing === 0
      ? `${what} synced yet. Contacts sync every hour.`
      : `${who}. Contacts not synced by the send time won't receive this campaign.`;
  }
  return o.missing === 0
    ? `${what} included in this send.`
    : `${who} and won't receive this campaign.`;
}

/** Where someone agreed to marketing email, for the places the app records. */
const YES_PLACES: Readonly<Record<string, string>> = {
  booking_form: "Booking form",
  contact_form: "Contact form",
  profile: "Profile settings",
  "profile settings": "Profile settings",
  "news form": "News page",
  account: "Account sign-up",
};

/** Where a contact stands with marketing email, as its tag and the export say it. */
export const LIST_STATUS_LABEL: Readonly<Record<ListStatus, string>> = {
  SUBSCRIBED: "Subscribed",
  UNSUBSCRIBED: "Unsubscribed",
  LEFT_OUT: "Not subscribed",
};

/**
 * How someone agreed (the consent record's source), in the team's words: an
 * older import's own words without its list tag, "Previous list: Accounts",
 * "Booking form". Null when there's nothing on record.
 */
export function consentHowWords(source: string | null): string | null {
  const how = source?.trim();
  if (!how) return null;
  if (how.startsWith("import:")) return how.replace(/^import:[^:]*:?\s*/, "") || null;
  if (how.startsWith("legacy:")) return `Previous list: ${how.slice("legacy:".length)}`;
  if (how.startsWith("staff:")) return "Added by staff";
  return YES_PLACES[how] ?? how.replace(/_/g, " ");
}

/**
 * The Mailing list's Date added: the day they agreed or, with no yes on
 * record, which nobody needs, the day KOS first had them. It's the list's
 * order too.
 */
export function dateAdded(
  c: Pick<MarketingContactRow, "consentAt" | "createdAt">,
  now: Date = new Date()
): string {
  return teamDay(c.consentAt ?? c.createdAt, now);
}

/** The Mailing list's filter, a list: "Boat show · 1,204 subscribed", or "· 212 unsubscribed" when nobody is left on it. */
export function listOptionLabel(l: MailingListCount): string {
  const n =
    l.subscribed > 0 || l.unsubscribed === 0
      ? `${l.subscribed.toLocaleString("en-US")} subscribed`
      : `${l.unsubscribed.toLocaleString("en-US")} unsubscribed`;
  return `${l.label} · ${n}`;
}

/* ── Add contacts ───────────────────────────────────────────────────── */

/** Why rows were skipped, for one and for many: "1 duplicate", "12 duplicates". */
const SKIP_WORDS: Readonly<Record<SkipReason, readonly [string, string]>> = {
  noEmail: ["without an email address", "without an email address"],
  broken: ["invalid address", "invalid addresses"],
  throwaway: ["disposable or spam address", "disposable or spam addresses"],
  bookingSite: ["booking site address", "booking site addresses"],
  minor: ["under 18", "under 18"],
  askedOut: ["opted out", "opted out"],
  notMarkedOut: ["not marked as unsubscribed", "not marked as unsubscribed"],
  repeat: ["duplicate", "duplicates"],
};

/** One count of what a file will do, or did: "New contacts" 4,102, with a short note under some. */
export interface FileCount {
  label: string;
  n: number;
  note?: string;
}

/** The rows of a file KOS passes over, and why: "Skipped" 27, "12 without an email address, 15 duplicates". */
export function skippedCount(skipped: Record<SkipReason, number>): FileCount | null {
  const why = SKIP_REASONS.filter((r) => skipped[r] > 0);
  if (why.length === 0) return null;
  return {
    label: "Skipped",
    n: why.reduce((sum, r) => sum + skipped[r], 0),
    note: why
      .map(
        (r) => `${skipped[r].toLocaleString("en-US")} ${SKIP_WORDS[r][skipped[r] === 1 ? 0 : 1]}`
      )
      .join(", "),
  };
}

/** What the button does, before it's pressed and once it's finished. */
const CHANGED: Readonly<Record<ImportMode, readonly [string, string]>> = {
  ADD: ["New contacts", "Contacts added"],
  OPT_OUT: ["Contacts to unsubscribe", "Contacts unsubscribed"],
};

/** What a file will do or, once it's `done`, did: a count to a row, what the button does first. */
export function fileCounts(
  mode: ImportMode,
  outcome: ImportOutcome,
  skipped: Record<SkipReason, number>,
  done: boolean
): FileCount[] {
  const { changed, unchanged, leftOut } = outcome;
  const skippedRows = skippedCount(skipped);
  return [
    { label: CHANGED[mode][done ? 1 : 0], n: changed },
    ...(unchanged > 0
      ? [
          mode === "ADD"
            ? { label: "Already in KOS", n: unchanged, note: "Not changed" }
            : { label: "Already unsubscribed", n: unchanged },
        ]
      : []),
    ...(leftOut > 0
      ? [{ label: "Not eligible", n: leftOut, note: "Works with KOS or has a deactivated login" }]
      : []),
    ...(skippedRows ? [skippedRows] : []),
  ];
}

/** A file to add that marks people as unsubscribed: how to have KOS keep that too. Null when it marks none. */
export function keepTheirNoLine(
  mode: ImportMode,
  file: Pick<FilePeople, "skipped">
): string | null {
  if (mode !== "ADD" || file.skipped.askedOut === 0) return null;
  return "To unsubscribe the opted-out contacts in KOS, import this file again as Unsubscribed.";
}

/** How many of a file's unreadable addresses are written out. */
const UNREAD_SHOWN = 5;

/**
 * The addresses KOS couldn't read in a file of people who asked not to be
 * emailed, as the file has them, so staff find each one: "2 invalid
 * addresses can't be unsubscribed: john smith@…; jane. doe@…. Correct them
 * in the file, then import it again." Null when it read them all. Importing a
 * file twice does no harm.
 */
export function toCheckLine(toCheck: string[]): string | null {
  const n = toCheck.length;
  if (n === 0) return null;
  const shown = toCheck.slice(0, UNREAD_SHOWN);
  if (n > UNREAD_SHOWN) shown.push(`and ${(n - UNREAD_SHOWN).toLocaleString("en-US")} more`);
  const one = n === 1;
  return `${n.toLocaleString("en-US")} invalid ${one ? "address" : "addresses"} can't be unsubscribed: ${shown.join("; ")}. Correct ${one ? "it" : "them"} in the file, then import it again.`;
}

/** What a file did, in one line: "4,102 contacts added to Boat show." */
export function fileDoneLine(mode: ImportMode, list: string, changed: number): string {
  if (mode === "ADD") {
    return changed > 0 ? `${contacts(changed)} added to ${list}.` : "No new contacts to add.";
  }
  return changed > 0 ? `${contacts(changed)} unsubscribed.` : "No contacts to unsubscribe.";
}

/** A file that stopped part way: how far it got, and why. */
export function fileStoppedLine(sent: number, inFile: number, error: string): string {
  if (sent === 0) return `${error} Nothing was imported.`;
  return `Import stopped at ${sent.toLocaleString("en-US")} of ${contacts(inFile)}. ${error} Resume import continues from there.`;
}

const LEFT_OUT: Readonly<Record<WhyNotMailed, string>> = {
  NO_EMAIL: "no email address on file",
  NOT_A_TEST_ADDRESS: "only test addresses receive email here",
  UNSUBSCRIBED: "unsubscribed",
  BOOKING_SITE_ADDRESS: "booking site address",
  BROKERS_CLIENT: "client of a broker",
  DEACTIVATED: "deactivated login",
  WORKS_WITH_KOS: "works with KOS. News can be turned on in their profile",
};

/** One contact who wasn't added, and why. */
export function notAddedLine(
  o: Exclude<AddPersonOutcome, { result: "ADDED" }>,
  now: Date = new Date()
): string {
  switch (o.result) {
    case "ALREADY_ON":
      return "This contact is already on the mailing list.";
    case "UNSUBSCRIBED":
      return `This contact unsubscribed${o.at ? ` on ${teamDay(o.at, now)}` : ""}. Only the contact can resubscribe.`;
    case "LEFT_OUT":
      return `This contact is in KOS but can't receive marketing email: ${LEFT_OUT[o.whyNot]}.`;
  }
}
