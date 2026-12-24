import type { CampaignEmailOffer } from "@/features/marketing/lib/campaign-email";
import type { Campaign } from "@/features/marketing/marketing.types";
import { offerPath } from "@/features/offers/domain/offer-rules";
import {
  addDays,
  atLocalMinutes,
  localDate,
  minutesAfterLocalMidnight,
  type LocalDate,
  TEAM_TIMEZONE,
} from "@/shared/domain/local-time";
import { RULES } from "@/shared/domain/policy";
import { gsmSafe, smsLength, withStopLine } from "@/shared/domain/sms";
import { assertCents } from "@/shared/money/cents";
import type { Cents } from "@/shared/money/types";

/**
 * The text that can go with a campaign's email (rule 14.9): what it says, whether it can go, and
 * the hours it may go in. Pure: the draft's preview, the test text and the real one all come from
 * here, so they never differ.
 */

const SITE = "https://www.kosyachts.com";
/** Every text starts with who it's from: carriers and US law both ask for it. */
const FROM = "KOS Yachts:";

/** Until Twilio's messaging service is connected (campaign-texts.flow.ts, offerTextsAvailable). */
export const TEXTS_NOT_SET_UP = "SMS isn't connected yet.";

/** Longer costs more and gets cut short on some phones. */
export const TEXT_MAX_MESSAGES = 2;
/** What the field takes. Two messages hold about 300 with the name, the offer and the STOP line. */
export const TEXT_BODY_MAX = 320;

/** The words as they're sent: who it's from, the message, the offer and its link, and how to stop. */
export function campaignText(body: string, offer: CampaignEmailOffer | null): string {
  const words = gsmSafe(body).trim();
  const named = /^kos yachts\b/i.test(words) ? words : `${FROM} ${words}`;
  const lines = [named];
  if (offer) {
    const typed = words
      .toUpperCase()
      .split(/[^A-Z0-9]+/)
      .includes(offer.code);
    if (!typed) lines.push(`Use code ${offer.code}${offer.bookBy ? ` by ${offer.bookBy}` : ""}.`);
    const link = `${SITE}${offerPath(offer.code)}`;
    if (!words.toLowerCase().includes(link.toLowerCase())) lines.push(link);
  }
  return withStopLine(gsmSafe(lines.join("\n")));
}

/** "[add the boat's name]", as the starters leave it. */
const GAP = /\[add [^\]\n]+\]/i;
/** Anything a phone turns into a link. */
const LINK =
  /(?:https?:\/\/|www\.)\S+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|co|io|ly|me|link|app|us|gl|to|info|biz)\b\S*/gi;
/** Carriers hold back texts about alcohol unless every reader's age is checked. */
const ALCOHOL =
  /(?<!\p{L})(alcohol|beers?|wines?|champagne|prosecco|rosé|vodka|tequila|rum|whiske?y|cocktails?|margaritas?|mimosas?|liquor|booze|open bar)(?!\p{L})/iu;

/** The links in it, without the full stop or bracket after them. */
const linksIn = (body: string) =>
  (body.match(LINK) ?? []).map((link) => link.replace(/[.,;:!?)\]'"]+$/, ""));

const isOurs = (link: string) => {
  const host = link
    .replace(/^https?:\/\//i, "")
    .split(/[/?#:]/)[0]
    .toLowerCase();
  return host === "kosyachts.com" || host.endsWith(".kosyachts.com");
};

/** What stops this text, as one sentence, or null. Blank words are no text at all, so nothing stops them. */
export function textProblem(body: string, offer: CampaignEmailOffer | null): string | null {
  if (!body.trim()) return null;
  const gap = GAP.exec(body)?.[0];
  if (gap) return `Replace the placeholder ${gap}.`;
  const foreign = linksIn(body).find((link) => !isOurs(link));
  if (foreign) return `Remove ${foreign}. Text messages can only link to kosyachts.com.`;
  const drink = ALCOHOL.exec(body)?.[0];
  if (drink) return `Remove "${drink}". Carriers block text messages that mention alcohol.`;
  if (smsLength(campaignText(body, offer)).messages > TEXT_MAX_MESSAGES) {
    return "Shorten the message.";
  }
  return null;
}

// ----------------------------------------------------------------------------
// When it goes
// ----------------------------------------------------------------------------

const minutesOf = (at: Date) => minutesAfterLocalMidnight(at, TEAM_TIMEZONE);

/** The minute of the day texts may start: noon, and 2 PM on a Sunday. */
function firstMinute(day: LocalDate): number {
  const sunday = new Date(`${day}T12:00:00Z`).getUTCDay() === 0;
  return (sunday ? RULES.offerTextSundayFromHour : RULES.offerTextFromHour) * 60;
}

/**
 * When a campaign's texts may start: with its email, but only from noon to 8 PM in Miami (2 PM on
 * a Sunday), which is daytime from New York to Alaska. An email that goes after 7 PM is followed
 * the next day.
 */
export function textDueAt(emailAt: Date): Date {
  const day = localDate(emailAt, TEAM_TIMEZONE);
  const minutes = minutesOf(emailAt);
  if (minutes < firstMinute(day)) return atLocalMinutes(day, firstMinute(day), TEAM_TIMEZONE);
  if (minutes < RULES.offerTextLastStartHour * 60) return emailAt;
  const next = addDays(day, 1);
  return atLocalMinutes(next, firstMinute(next), TEAM_TIMEZONE);
}

/** 8 PM on the day texts were due: none goes after it, that day or later. */
export function textClosesAt(dueAt: Date): Date {
  return atLocalMinutes(
    localDate(dueAt, TEAM_TIMEZONE),
    RULES.offerTextUntilHour * 60,
    TEAM_TIMEZONE
  );
}

/** Twilio gives up on a text it couldn't deliver by closing time, or in 4 hours. */
const MAX_VALID_SECONDS = 4 * 3600;
/** Handed over this close to closing time, a text could arrive after it. */
const LAST_MINUTES = 15;

/** How long Twilio may keep trying one handed over now, in seconds, or null when it's too late to. */
export function textValidSeconds(now: Date, closesAt: Date): number | null {
  const left = Math.floor((closesAt.getTime() - now.getTime()) / 1000);
  return left < LAST_MINUTES * 60 ? null : Math.min(left, MAX_VALID_SECONDS);
}

/** Whether offers may be texted at this moment. */
export function inTextHours(now: Date): boolean {
  const minutes = minutesOf(now);
  const from = firstMinute(localDate(now, TEAM_TIMEZONE));
  return minutes >= from && minutes < RULES.offerTextUntilHour * 60;
}

// ----------------------------------------------------------------------------
// Where it stands
// ----------------------------------------------------------------------------

export type CampaignTextState = "SCHEDULED" | "SENDING" | "SENT" | "CANCELLED" | "NOT_SENT";

/** Where a sent or scheduled campaign's text stands. `cancelled`: someone pressed Cancel SMS. */
export function campaignTextState(
  c: Pick<Campaign, "textRecipientCount" | "textDueAt" | "textFinishedAt">,
  cancelled: boolean,
  now: Date
): CampaignTextState {
  if (c.textDueAt === null || !c.textRecipientCount) return "NOT_SENT";
  if (c.textFinishedAt !== null) return cancelled ? "CANCELLED" : "SENT";
  return c.textDueAt > now ? "SCHEDULED" : "SENDING";
}

/** What Twilio and the carriers charge for one message, about. A text of two counts as two. */
const CENTS_PER_MESSAGE = 1.3;

/** What texting this many people costs, in cents, about. */
export function textCostCents(words: string, recipients: number): Cents {
  return assertCents(Math.ceil(smsLength(words).messages * recipients * CENTS_PER_MESSAGE));
}
