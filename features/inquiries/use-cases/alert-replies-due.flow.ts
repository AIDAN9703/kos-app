import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { getCustomer } from "@/features/customers/queries/customers.reads";
import type { JobResult } from "@/features/jobs/job.types";
import { JobTally } from "@/features/jobs/jobs/tally";
import { alertTeam } from "@/features/messaging/alerts";
import { getTrip, tripsNeedingWork } from "@/features/trips/queries/trips.reads";
import { BOOKING_SOURCE_LABELS } from "@/features/trips/trip-presentation";
import { RULES } from "@/shared/domain/policy";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { listInquiriesAwaitingReply } from "../queries/inquiries.reads";

const HOUR_MS = 3_600_000;

/** "21 hours ago": the alert reads the same in every time zone. */
function hoursAgo(at: Date, now: Date): string {
  const hours = Math.max(0, Math.floor((now.getTime() - at.getTime()) / HOUR_MS));
  return `${hours} hour${hours === 1 ? "" : "s"} ago`;
}

/** "in 3 hours", or "overdue by 2 hours". */
function dueIn(at: Date, now: Date): string {
  const hours = Math.round((at.getTime() - now.getTime()) / HOUR_MS);
  if (hours >= 0) return `in ${hours} hour${hours === 1 ? "" : "s"}`;
  return `overdue by ${-hours} hour${hours === -1 ? "" : "s"}`;
}

/**
 * Job reply-alerts (rule 5.3): the site promises a reply within 24 hours, so
 * the team is alerted about NEW inquiries and REQUEST trips still REQUESTED
 * once they are 20 hours old, up to 48 hours (the lookback, so a first run
 * never mails out history). Each is alerted once (`team:reply_due:<id>`).
 * Reads only; alertTeam never throws. The counts are what each run found,
 * then what each send did: a repeat run within the window is all "duplicate".
 */
export async function alertRepliesDueFlow(now: Date): Promise<JobResult> {
  const from = new Date(now.getTime() - RULES.alertLookbackHours * HOUR_MS);
  const to = new Date(now.getTime() - RULES.inquiryAlertHours * HOUR_MS);
  const tally = new JobTally("reply-alerts", ["inquiries", "requests", "noTeamRecipient"]);

  const inquiries = await listInquiriesAwaitingReply(db, from, to);
  tally.add("inquiries", inquiries.length);
  for (const i of inquiries) {
    tally.alerted(
      await alertTeam({
        kind: "reply_due",
        subject: `Reply due: ${i.customerName}`,
        heading: `A lead is waiting for a reply (promised within ${RULES.inquiryReplyHours} hours)`,
        lines: [
          { label: "Guest", value: i.customerName },
          { label: "Came in", value: hoursAgo(i.createdAt, now) },
          { label: "Reply due", value: dueIn(i.replyDueAt, now) },
          { label: "Source", value: BOOKING_SOURCE_LABELS[i.source] },
          { label: "Assigned", value: i.staffName ?? "Unassigned" },
        ],
        inquiryId: i.id,
        dedupeKey: `team:reply_due:${i.id}`,
      })
    );
  }

  let requests = 0;
  const policy = await getPolicy(db);
  const due = await tripsNeedingWork(db, "requests_awaiting_reply", now, policy);
  for (const { tripId } of due) {
    const trip = await getTrip(db, tripId);
    if (!trip) continue;
    const customer = await getCustomer(db, trip.customerId);
    const ref = formatTripRef(trip.number);
    tally.alerted(
      await alertTeam({
        kind: "reply_due",
        subject: `Reply due: request ${ref}`,
        heading: `A booking request is waiting for a reply (promised within ${RULES.inquiryReplyHours} hours)`,
        lines: [
          { label: "Trip", value: ref },
          { label: "Guest", value: customer?.name ?? null },
          { label: "Came in", value: hoursAgo(trip.createdAt, now) },
        ],
        tripId,
        dedupeKey: `team:reply_due:${tripId}`,
      })
    );
    requests += 1;
  }
  tally.add("requests", requests);
  if (due.length !== requests)
    tally.note(`${due.length - requests} request(s) vanished before alerting`);

  return tally.result();
}
