/**
 * What a campaign needs before it goes out, as one plain sentence each. Pure:
 * the send flow checks them, and the editor shows the same ones before the
 * team clicks Send.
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
    if (gap) return { field, message: `Fill in the gap: ${gap}.` };
  }
  return null;
}

/** What people can press in the message: a link, an email address or a phone number. */
const PRESSABLE = /https?:\/\/|www\.|tel:|\S@\S|\d{3}\W{0,2}\d{3}\W?\d{4}/i;

/** Said of an email whose only link would be Unsubscribe: a holiday "offer" with no offer picked. */
export const NOTHING_TO_PRESS =
  "There's nothing to press in this email yet. Pick an offer, or add a button.";

type CampaignContent = CampaignWords & { buttonUrl: string | null; offerId: string | null };

export function hasNothingToPress(c: CampaignContent): boolean {
  return !c.offerId && !c.buttonLabel?.trim() && !c.buttonUrl?.trim() && !PRESSABLE.test(c.body);
}

/** The first thing missing, or null when the campaign is ready. */
export function campaignProblem(c: CampaignContent, mailingAddress: string | null): string | null {
  if (!mailingAddress?.trim()) {
    return "Add the company's mailing address first. Every marketing email has to show one.";
  }
  if (!c.subject.trim()) return "Add a subject line.";
  if (!c.body.trim() && !c.heading.trim()) return "Write the email first.";
  const gap = campaignGap(c);
  if (gap) return gap.message;
  if (c.buttonLabel?.trim() && !c.buttonUrl?.trim()) return "The button needs a link.";
  if (c.buttonUrl?.trim() && !c.buttonLabel?.trim()) return "The button needs a label.";
  if (hasNothingToPress(c)) return NOTHING_TO_PRESS;
  return null;
}

const MIN_SCHEDULE_MINUTES = 5;
const MAX_SCHEDULE_DAYS = 30;

/** A schedule time Resend will take: at least 5 minutes out, within 30 days. */
export function scheduleProblem(scheduledAt: Date, now: Date): string | null {
  const ms = scheduledAt.getTime() - now.getTime();
  if (Number.isNaN(ms) || ms < MIN_SCHEDULE_MINUTES * 60_000) {
    return `Schedule it at least ${MIN_SCHEDULE_MINUTES} minutes from now.`;
  }
  if (ms > MAX_SCHEDULE_DAYS * 86_400_000)
    return `Schedule it within the next ${MAX_SCHEDULE_DAYS} days.`;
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
  const n = pendingRemovals.toLocaleString("en-US");
  const who = pendingRemovals === 1 ? "person still has" : "people still have";
  return `${n} ${who} to come off the email service's list. Sync first, so they don't get this.`;
}

/**
 * Nobody on the picked list would get it. Off the live site only test
 * addresses (…@resend.dev) get campaigns, so a list with none says why.
 */
export function emptyAudienceProblem(testAddressesOnly: boolean): string {
  return testAddressesOnly
    ? "Off the live site only test addresses (…@resend.dev) get campaigns, and this list has none."
    : "Nobody on that list is subscribed.";
}
