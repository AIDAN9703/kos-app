/**
 * The scheduled jobs and their steps in words (PORTALS 10.3). One place for
 * Settings > Automations and Needs you's failed-job rows, so a bell row and
 * the panel its button opens name the same job and the same steps. Pure.
 */

const JOB_INFO: Readonly<Record<string, { title: string; schedule: string }>> = {
  tick: { title: "Trips and messages", schedule: "Every 15 minutes" },
  daily: { title: "Daily checks", schedule: "Every day" },
  "calendar-sync": { title: "Calendar import", schedule: "Every hour" },
  "marketing-sync": { title: "Marketing sync", schedule: "Every hour" },
  "owner-payouts": { title: "Owner payouts", schedule: "Every day" },
};

const STEP_LABELS: Readonly<Record<string, string>> = {
  "sweep-holds": "Release expired holds",
  "expire-checkouts": "Expire stale checkouts",
  "complete-trips": "Complete ended trips",
  "lose-expired": "Close past unpaid trips",
  "confirm-ready": "Confirm ready trips",
  "trip-figures": "Trip figures: catch up",
  "reply-alerts": "Reply-due alerts",
  "not-confirmed-alerts": "Not-confirmed alerts",
  "owner-asks": "Owner asks and reminders",
  "owner-declines": "Escalate an owner's no",
  "trip-details": "Trip details emails",
  "balance-reminders": "Balance reminders",
  "thank-you": "Thank-you emails",
  "welcome-email": "Welcome emails",
  "chat-nudges": "New-message emails",
  "retry-messages": "Retry failed messages",
  "campaign-texts": "Campaign SMS",
  "publish-news": "Scheduled news posts",
  "insurance-reminders": "Insurance reminders",
  "stripe-reconcile": "Stripe reconcile",
  "monthly-statements": "Monthly statements",
  "captain-tomorrow": "Captains' trip-tomorrow notices",
  "close-stale-leads": "Close quiet leads",
  "clear-old-sessions": "Clear old sessions",
  "trip-figures-audit": "Trip figures: check",
  "calendar-sync": "Import boat calendars",
  "marketing-sync": "Update the mailing list in Resend",
  "buffer-posts": "Social post status",
  "owner-payouts": "Release owner pay",
};

/** "noTeamRecipient" or "no-team-recipient" → "no team recipient". */
export function keyWords(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .toLowerCase()
    .trim();
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A job's name: "Trips and messages". A job not listed here reads as its key in words. */
export function jobTitle(job: string): string {
  return JOB_INFO[job]?.title ?? capitalized(keyWords(job));
}

/** How often a job runs: "Every 15 minutes", or "" for a job not listed here. */
export function jobSchedule(job: string): string {
  return JOB_INFO[job]?.schedule ?? "";
}

/** A step's name: "Release expired holds". A step not listed here reads as its key in words. */
export function stepLabel(step: string): string {
  return STEP_LABELS[step] ?? capitalized(keyWords(step));
}

/**
 * When each job runs, as vercel.json schedules it, in UTC: every
 * `everyMinutes`, starting `offsetMinutes` into the cycle ("0 13 * * *" is
 * every 1440 minutes, 780 in). job-words.test.ts checks it against vercel.json.
 */
export const JOB_CADENCE: Readonly<
  Record<string, { everyMinutes: number; offsetMinutes: number }>
> = {
  tick: { everyMinutes: 15, offsetMinutes: 0 },
  daily: { everyMinutes: 1440, offsetMinutes: 13 * 60 },
  "calendar-sync": { everyMinutes: 60, offsetMinutes: 0 },
  "marketing-sync": { everyMinutes: 60, offsetMinutes: 30 },
  "owner-payouts": { everyMinutes: 1440, offsetMinutes: 15 * 60 },
};

const MINUTE_MS = 60_000;

/** The job's next scheduled start after `now`; null for a job with no schedule here. */
export function nextRunAt(job: string, now: Date): Date | null {
  const cadence = JOB_CADENCE[job];
  if (!cadence) return null;
  const { everyMinutes, offsetMinutes } = cadence;
  const minutes = Math.floor(now.getTime() / MINUTE_MS);
  const cycle = Math.floor((minutes - offsetMinutes) / everyMinutes) + 1;
  return new Date((cycle * everyMinutes + offsetMinutes) * MINUTE_MS);
}

/**
 * When a job that last started at `lastStartedAt` counts as late (PORTALS
 * 10.1 row 42): twice its interval with no run since. Null for a job with no
 * schedule here.
 */
export function jobLateAt(job: string, lastStartedAt: Date): Date | null {
  const cadence = JOB_CADENCE[job];
  return cadence ? new Date(lastStartedAt.getTime() + 2 * cadence.everyMinutes * MINUTE_MS) : null;
}
