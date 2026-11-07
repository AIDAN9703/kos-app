import { formatInTimeZone } from "date-fns-tz";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { Job } from "./end-job.validation";

/**
 * The words around ⋯ Stop being a captain / Stop being crew: the trips the
 * dialog warns about, and the toast after saving. Pure, so the person page's
 * view model, the dialog and the action share them.
 */

/** One trip boat a person works on that hasn't started (listUpcomingJobBoats), as the dialog lists it. */
export interface UpcomingJob {
  tripId: string;
  tripBoatId: string;
  /** "KOS-1006" */
  ref: string;
  boatName: string;
  /** "Thu, Nov 12" on the boat's clock, with the year when it isn't this year. */
  day: string;
}

/**
 * A trip's day as the person page's dialogs list it: "Thu, Nov 12" on its
 * own clock, with the year when it isn't this year there.
 */
export function listedTripDay(startsAt: Date, timezone: string, now: Date): string {
  const sameYear =
    formatInTimeZone(startsAt, timezone, "yyyy") === formatInTimeZone(now, timezone, "yyyy");
  return formatInTimeZone(startsAt, timezone, sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

/** The rows listUpcomingJobBoats returns, for the dialog (`now` decides whether a day shows its year). */
export function upcomingJobsFrom(
  rows: readonly {
    tripId: string;
    tripNumber: number;
    tripBoatId: string;
    boatName: string;
    startsAt: Date;
    timezone: string;
  }[],
  now: Date
): UpcomingJob[] {
  return rows.map((r) => ({
    tripId: r.tripId,
    tripBoatId: r.tripBoatId,
    ref: formatTripRef(r.tripNumber),
    boatName: r.boatName,
    day: listedTripDay(r.startsAt, r.timezone, now),
  }));
}

/** "KOS-1006", "KOS-1006 and KOS-1007", "KOS-1006, KOS-1007 and KOS-1009". */
export function andList(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** The dialog's title: "Stop Ana Ruiz being a captain?" */
export function stopJobTitle(job: Job, name: string): string {
  return job === "captain" ? `Stop ${name} being a captain?` : `Stop ${name} being crew?`;
}

/** The ⋯ item and the dialog's red button. */
export function stopJobLabel(job: Job): string {
  return job === "captain" ? "Stop being a captain" : "Stop being crew";
}

/** What stopping does, under the dialog's title. */
export function stopJobDescription(job: Job): string {
  return job === "captain"
    ? "They can't be put on trips as captain any more. Their license details are kept, so you can make them a captain again."
    : "They can't be put on trips as crew any more. Their notes are kept, so you can make them crew again.";
}

/** The warning above the trips they'd come off (none: null). */
export function stopJobWarning(job: Job, jobs: readonly UpcomingJob[]): string | null {
  if (jobs.length === 0) return null;
  const trips = new Set(jobs.map((j) => j.ref)).size;
  if (job === "captain") {
    return trips === 1
      ? "They're the captain on this trip. They'll be taken off it and told, and it will need a new captain."
      : "They're the captain on these trips. They'll be taken off them and told, and each will need a new captain.";
  }
  return trips === 1
    ? "They're crew on this trip. They'll be taken off it."
    : "They're crew on these trips. They'll be taken off them.";
}

/**
 * The toast after saving, naming the trips the save really changed:
 * "No longer a captain. Taken off KOS-1006 and KOS-1007: each needs a new captain."
 */
export function endJobMessage(job: Job, refs: readonly string[]): string {
  const done = job === "captain" ? "No longer a captain." : "No longer crew.";
  if (refs.length === 0) return done;
  if (job === "crew") return `${done} Taken off ${andList(refs)}.`;
  const needs = refs.length === 1 ? "it needs a new captain" : "each needs a new captain";
  return `${done} Taken off ${andList(refs)}: ${needs}.`;
}
