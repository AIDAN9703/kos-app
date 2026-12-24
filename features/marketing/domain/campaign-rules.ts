import { plural } from "@/shared/lib/utils/plural";

/**
 * What a campaign needs before it goes out, as one plain sentence each. Pure:
 * the send flow checks them, and the editor shows the same ones before the
 * team presses Send.
 */

interface CampaignWords {
  subject: string;
  previewText: string;
  heading: string;
  body: string;
  buttonLabel: string | null;
}

/** "[add the boat's name]", as the starters leave it. One with "(" right after it is a link. */
const GAP = /\[add [^\]\n]+\](?!\()/i;
const GAP_FIELDS = ["subject", "previewText", "heading", "body", "buttonLabel"] as const;

/** The first gap still to fill, and the field it's in. */
export function campaignGap(
  c: CampaignWords
): { field: (typeof GAP_FIELDS)[number]; message: string } | null {
  for (const field of GAP_FIELDS) {
    const gap = GAP.exec(c[field] ?? "")?.[0];
    if (gap) return { field, message: `Replace the placeholder ${gap}.` };
  }
  return null;
}

/** What people can press in the message: a link, an email address or a phone number. */
const PRESSABLE = /https?:\/\/|www\.|tel:|\S@\S|\d{3}\W{0,2}\d{3}\W?\d{4}/i;

/** Said of an email whose only link would be Unsubscribe: a holiday "offer" with no offer picked. */
export const NOTHING_TO_PRESS = "Add an offer, a button or a link.";

/** Said when no mailing address is saved yet, the welcome email's page included. */
export const ADDRESS_MISSING =
  "Add a mailing address. US law requires one in every marketing email.";

type CampaignContent = CampaignWords & { buttonUrl: string | null; offerId: string | null };

export function hasNothingToPress(c: CampaignContent): boolean {
  return !c.offerId && !c.buttonLabel?.trim() && !c.buttonUrl?.trim() && !PRESSABLE.test(c.body);
}

/** The first thing missing, or null when the campaign is ready. */
export function campaignProblem(c: CampaignContent, mailingAddress: string | null): string | null {
  return mailingAddress?.trim() ? contentProblem(c) : ADDRESS_MISSING;
}

/** The first thing missing in the email itself. */
export function contentProblem(c: CampaignContent): string | null {
  if (!c.subject.trim()) return "Enter a subject line.";
  if (!c.body.trim() && !c.heading.trim()) return "Enter a headline or body.";
  const gap = campaignGap(c);
  if (gap) return gap.message;
  if (c.buttonLabel?.trim() && !c.buttonUrl?.trim()) return "Enter a button link.";
  if (c.buttonUrl?.trim() && !c.buttonLabel?.trim()) return "Enter button text.";
  if (hasNothingToPress(c)) return NOTHING_TO_PRESS;
  return null;
}

const MIN_SCHEDULE_MINUTES = 5;
const MAX_SCHEDULE_DAYS = 30;

/** A schedule time Resend will take: at least 5 minutes out, within 30 days. */
export function scheduleProblem(scheduledAt: Date, now: Date): string | null {
  const ms = scheduledAt.getTime() - now.getTime();
  if (Number.isNaN(ms) || ms < MIN_SCHEDULE_MINUTES * 60_000) {
    return `Select a time at least ${MIN_SCHEDULE_MINUTES} minutes from now.`;
  }
  if (ms > MAX_SCHEDULE_DAYS * 86_400_000) {
    return `Select a date within the next ${MAX_SCHEDULE_DAYS} days.`;
  }
  return null;
}

/**
 * The sync guard: people who still have to come off Resend's lists, because
 * they unsubscribed or the rule leaves them out now (a new captain, a
 * broker's client). A campaign goes to a whole list there, so it waits for
 * them. (New subscribers still on their way only miss this one.) The
 * draft's page says the same, with Sync beside it.
 */
export function pendingProblem(pendingRemovals: number): string | null {
  if (pendingRemovals <= 0) return null;
  const who = `${plural(pendingRemovals, "contact")} ${pendingRemovals === 1 ? "has" : "have"}`;
  return `${who} to be removed from Resend, the email service, before this can be sent.`;
}

/** When the hourly marketing-sync job next runs: at half past (vercel.json). */
function nextSyncAt(now: Date): Date {
  const at = new Date(now);
  at.setUTCMinutes(30, 0, 0);
  if (at <= now) at.setUTCHours(at.getUTCHours() + 1);
  return at;
}

/**
 * How many of an audience a campaign reaches: only the ones Resend has (`ready`) when it goes
 * now, or before the hourly sync has run; everyone after that. Null `goesAt`: it goes now.
 */
export function reachable(
  size: { all: number; ready: number },
  goesAt: Date | null,
  now: Date
): number {
  return goesAt !== null && nextSyncAt(now) < goesAt ? size.all : size.ready;
}

/** Nobody in the picked audience is in Resend yet, so the campaign would reach nobody. */
export const NOT_SYNCED =
  "Contacts in this audience aren't synced yet. Sync contacts before you send.";

/**
 * Nobody in the picked audience would get it. Off the live site only test
 * addresses (…@resend.dev) get campaigns, so an audience with none says why.
 */
export function emptyAudienceProblem(testAddressesOnly: boolean): string {
  return testAddressesOnly
    ? "Only test addresses (…@resend.dev) receive campaigns from this test site, and this audience has none."
    : "This audience has no subscribers.";
}
