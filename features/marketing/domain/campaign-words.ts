/**
 * How a campaign is named: on screen, in Resend, in a copy and in the history
 * log. Pure and client-safe.
 */

import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";

/** The longest campaign name the editor saves. */
export const CAMPAIGN_NAME_MAX = 120;

/** What a campaign with no name is called: on screen as a placeholder, never saved. */
const UNTITLED_CAMPAIGN = "Untitled campaign";

const COPY_SUFFIX = " (copy)";

/**
 * Why a save was refused when the campaign is no longer a draft: someone
 * sent or scheduled it meanwhile (another tab, another person). The editor
 * knows it by these words: nothing in the form can fix it, and Duplicate
 * copies what was saved.
 */
export const NOT_A_DRAFT = "This campaign has already been sent or scheduled.";

/** Resend gave no answer to a send: it may be going out, so the campaign stays sent or scheduled. */
export const NO_ANSWER =
  "Resend, the email service, didn't confirm this send, so the campaign may already be sending. Check Broadcasts in Resend, and duplicate the campaign only if it isn't listed there.";

/** Resend refuses every campaign while the account has more contacts than its plan allows. */
export const PLAN_FULL =
  "The Resend plan doesn't cover this many contacts, so Resend won't send campaigns. Upgrade the plan in Resend, then try again.";

/** The connection dropped, or something broke on the way: nobody was told how the send ended. */
export const SEND_UNKNOWN =
  "This send couldn't be confirmed. Reload the page and check the campaign's status before sending again.";

/** Whether a send that failed with these words may have gone out all the same. */
export function mayHaveGoneOut(words: string): boolean {
  return [NOT_A_DRAFT, NO_ANSWER, SEND_UNKNOWN].includes(words);
}

/** A campaign as people read it: its name, else its subject, else "Untitled campaign". */
export function campaignLabel(c: { name: string; subject: string }): string {
  return c.name.trim() || c.subject.trim() || UNTITLED_CAMPAIGN;
}

/**
 * The name of a copy: "June open dates (copy)", cut so it still fits. An
 * unnamed campaign's copy stays unnamed (the screen shows the placeholder).
 */
export function copyName(name: string): string {
  const base = name.trim();
  if (!base) return "";
  return `${base.slice(0, CAMPAIGN_NAME_MAX - COPY_SUFFIX.length).trimEnd()}${COPY_SUFFIX}`;
}

/** Who sent or scheduled a campaign, from the history log (the campaign page's "Sent by"). */
export interface CampaignSender {
  how: "sent" | "scheduled";
  /** The staff member's name (or email), or null when their login is gone. */
  name: string | null;
  at: Date;
}

const people = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`;

/** "Wed, Oct 28, 9:00 AM ET": the team's clock. */
function teamTime(at: Date): string {
  return `${formatInTimeZone(at, TEAM_TIMEZONE, "EEE, MMM d, h:mm a")} ET`;
}

/** The history line for a send or a schedule. `answered` false: Resend gave no answer. */
export function sendSummary(c: {
  label: string;
  recipients: number | null;
  scheduledAt: Date | null;
  answered: boolean;
}): string {
  const to = c.recipients !== null ? ` to ${people(c.recipients)}` : "";
  if (c.scheduledAt) return `Scheduled “${c.label}”${to} for ${teamTime(c.scheduledAt)}`;
  if (!c.answered) return `Sent “${c.label}”${to}, but Resend didn't answer`;
  return `Sent “${c.label}”${to}`;
}

/**
 * A schedule Resend never confirmed (it didn't answer the Schedule, so there
 * is no broadcast to follow or cancel): the campaign page's line, and the
 * refusal if someone tries to cancel it.
 */
export const UNCONFIRMED_SCHEDULE =
  "Resend, the email service, never confirmed this schedule. Check Broadcasts in Resend before you duplicate the campaign.";

export function unscheduleSummary(label: string): string {
  return `Cancelled the schedule of “${label}”`;
}

/** Why an offer can't be stopped: a scheduled campaign would go out with a code that doesn't work. */
export function goesOutWithCode(c: { name: string; subject: string }, at: Date): string {
  const day = formatInTimeZone(at, TEAM_TIMEZONE, "EEE, MMM d");
  return `“${campaignLabel(c)}” is scheduled for ${day} with this code. Cancel it first.`;
}

/** The same, once its email is out and its texts aren't. */
export function textsGoOutWithCode(c: { name: string; subject: string }, at: Date): string {
  const day = formatInTimeZone(at, TEAM_TIMEZONE, "EEE, MMM d");
  return `The SMS of “${campaignLabel(c)}” is going out on ${day} with this code. Cancel it first.`;
}

/** Resend took a campaign, then sent it to nobody: the history line. */
export function failedSummary(label: string): string {
  return `Resend didn't send “${label}”`;
}

/** The same, on the draft it became again. `due`: when it should have gone. */
export function failedSendWords(due: Date): string {
  return `Resend, the email service, couldn't send it on ${teamTime(due)}. Check Broadcasts in Resend for the reason, then send it again.`;
}

export function deleteSummary(label: string): string {
  return `Deleted the draft “${label}”`;
}

/**
 * How long past its time a broadcast is left alone before "draft", "canceled" or "failed" is
 * believed. "Draft" may be a schedule Resend hasn't started yet, and the other two may have gone
 * to some people first: Resend's counts, which say so, can be 15 minutes old.
 */
export const OUTCOME_GRACE_MS = 60 * 60 * 1000;

/**
 * What a campaign whose time has passed becomes, from what Resend
 * says about its broadcast (`status`; null when Resend has no such broadcast):
 * - "sent": SENT;
 * - no broadcast at all (deleting a scheduled broadcast cancels it): a DRAFT again;
 * - "draft" (a schedule cancelled in its dashboard) or "canceled" (one stopped there after it
 *   started): a DRAFT again, once its time (`due`) is an hour gone (OUTCOME_GRACE_MS);
 * - "failed": FAILED, after the same hour. Resend took it and then didn't send it, as it does
 *   when the plan is full;
 * - "queued", "scheduled" or anything new: unchanged, the next run asks again.
 * The flow asks who got it before it makes a draft of one Resend had started (reachedAnyone).
 */
export function scheduledOutcome(
  status: string | null,
  due: Date | null,
  now: Date
): "SENT" | "DRAFT" | "FAILED" | "WAIT" {
  if (status === "sent") return "SENT";
  if (status === null) return "DRAFT";
  if (!due || now.getTime() - due.getTime() < OUTCOME_GRACE_MS) return "WAIT";
  if (status === "draft" || status === "canceled") return "DRAFT";
  if (status === "failed") return "FAILED";
  return "WAIT";
}
