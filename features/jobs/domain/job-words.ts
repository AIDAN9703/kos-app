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
  "reply-alerts": "Reply-due alerts",
  "not-confirmed-alerts": "Not-confirmed alerts",
  "trip-details": "Trip details emails",
  "balance-reminders": "Balance reminders",
  "thank-you": "Thank-you emails",
  "retry-messages": "Retry failed messages",
  "insurance-reminders": "Insurance reminders",
  "stripe-reconcile": "Stripe reconcile",
  "monthly-statements": "Monthly statements",
  "calendar-sync": "Import boat calendars",
  "marketing-sync": "Send consent changes to Resend",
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
