/**
 * How a campaign is named: on screen, in Resend, in a copy and in the history
 * log. Pure and client-safe.
 */

import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";

/** The longest campaign name the editor saves. */
export const CAMPAIGN_NAME_MAX = 120;

/** What a campaign with no name is called: on screen as a placeholder, never saved. */
export const UNTITLED_CAMPAIGN = "Untitled campaign";

const COPY_SUFFIX = " (copy)";

/**
 * Why a save was refused when the campaign is no longer a draft: someone
 * sent or scheduled it meanwhile (another tab, another person). The editor
 * knows it by these words: nothing in the form can fix it, and Make a copy
 * copies what was saved.
 */
export const NOT_A_DRAFT = "This campaign has already been sent or scheduled.";

/** Resend gave no answer to a send: it may be going out, so the campaign stays sent or scheduled. */
export const NO_ANSWER =
  "Resend didn't answer, so this campaign may already be going out. Check Broadcasts in Resend; if it isn't there, send it again as a new campaign.";

/** The connection dropped, or something broke on the way: nobody was told how the send ended. */
export const SEND_UNKNOWN =
  "Something went wrong before we heard back. Reload this page and look before you send it again.";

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
  "We couldn't confirm this was scheduled. Before you copy it and send again, look for it under Broadcasts in Resend, the email service.";

export function unscheduleSummary(label: string): string {
  return `Cancelled the schedule of “${label}”`;
}

/** Why an offer can't be stopped: a scheduled campaign would go out with a code that doesn't work. */
export function goesOutWithCode(c: { name: string; subject: string }, at: Date): string {
  const day = formatInTimeZone(at, TEAM_TIMEZONE, "EEE, MMM d");
  return `“${campaignLabel(c)}” goes out ${day} with this code. Cancel it first.`;
}

export function deleteSummary(label: string): string {
  return `Deleted the draft “${label}”`;
}

/**
 * How long past its time a broadcast Resend still calls "draft" is taken as
 * cancelled. Before that it may be a schedule Resend hasn't started yet.
 */
export const DRAFT_GRACE_MS = 60 * 60 * 1000;

/**
 * What a scheduled campaign whose time has passed becomes, from what Resend
 * says about its broadcast (`status`; null when Resend has no such broadcast):
 * - "sent": SENT;
 * - "canceled", or no broadcast at all (deleting a scheduled broadcast
 *   cancels it): a DRAFT again;
 * - "draft": Resend says this of a schedule cancelled in its dashboard, but
 *   may say it of one it hasn't started yet too, so it's a DRAFT again only
 *   once its time (`due`) is an hour gone (DRAFT_GRACE_MS). Until then the
 *   campaign waits, so nobody sends it twice;
 * - "queued", "scheduled" or anything new: unchanged, the next run asks again.
 */
export function scheduledOutcome(
  status: string | null,
  due: Date | null,
  now: Date
): "SENT" | "DRAFT" | "WAIT" {
  if (status === "sent") return "SENT";
  if (status === null || status === "canceled") return "DRAFT";
  if (status === "draft" && due && now.getTime() - due.getTime() >= DRAFT_GRACE_MS) {
    return "DRAFT";
  }
  return "WAIT";
}
