import { db } from "@/database/client";
import type { TeamAlert } from "@/features/messaging/alerts";
import { sendMessage } from "@/features/messaging/send";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { textWhen } from "@/features/trips/domain/owner-ask";
import { declineWords } from "@/features/trips/domain/owner-job";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { declineEscalatesAt, DECLINE_ESCALATION_WORKING_HOURS } from "../domain/working-hours";
import type { JobResult } from "../job.types";
import { activeAdminEmails, unhandledDeclines, type UnhandledDecline } from "../queries/jobs.reads";
import { recipientKey } from "./dedupe-keys";
import { forEachItem, JobTally } from "./tally";

const HOUR_MS = 3_600_000;

/** Once per no: asking again and a second no make a new one. */
export function declineEscalationKey(tripBoatId: string, declinedAt: Date): string {
  return `team:owner_declined_escalated:${tripBoatId}:${declinedAt.toISOString()}`;
}

/** The email: "Still open: Bayview can't do KOS-1055 · Sat Nov 28". */
function escalationAlert(d: UnhandledDecline, dedupeKey: string): TeamAlert {
  const owner = ownerShortName(d.ownerName, d.ownerIsHouse);
  const ref = formatTripRef(d.tripNumber);
  const when = textWhen(d.startsAt, d.endsAt, d.timezone);
  const why = declineWords(d.declineReason);
  return {
    kind: "owner_declined_escalated",
    subject: `Still open: ${owner} can't do ${ref} · ${when.split(",")[0]}`,
    heading: `Nobody has acted on ${owner}'s no`,
    lines: [
      { label: "Trip", value: ref },
      { label: "Boat", value: d.boatName },
      { label: "When", value: when },
      { label: "Why", value: why ? why.charAt(0).toUpperCase() + why.slice(1) : null },
      { label: "Assigned", value: d.assigneeName ?? "Nobody" },
    ],
    note: "It's been 4 working hours. Offer another boat, or mark the trip lost.",
    link: `${getBaseUrl()}/admin/trips/${d.tripId}?offer=${d.tripBoatId}`,
    tripId: d.tripId,
    dedupeKey,
  };
}

/**
 * Step owner-declines of the tick (PORTALS 7.7.6, 10.1 row 11): an owner's
 * no that nobody has acted on within 4 working hours (declineEscalatesAt, in
 * the team's zone) goes to every admin by email, once per no: each admin's
 * copy is keyed `<key>:to:<address>`. Needs you puts the same row in every
 * admin's Mine from the same moment. Acting on the no (another boat, Mark
 * lost, ask again) takes it off the list before it goes.
 */
export async function ownerDeclineEscalations(now: Date): Promise<JobResult> {
  const tally = new JobTally("owner-declines", ["candidates", "notYet", "escalated", "noTeamRecipient"]);
  // 4 working hours are at least 4 hours, so nothing newer can be due.
  const declines = await unhandledDeclines(
    db,
    now,
    new Date(now.getTime() - DECLINE_ESCALATION_WORKING_HOURS * HOUR_MS)
  );
  tally.add("candidates", declines.length);
  const due = declines.filter((d) => declineEscalatesAt(d.declinedAt, DEFAULT_TIMEZONE).getTime() <= now.getTime());
  tally.add("notYet", declines.length - due.length);
  if (due.length === 0) return tally.result();

  const admins = await activeAdminEmails(db);
  await forEachItem(
    due,
    tally,
    (d) => `trip boat ${d.tripBoatId}`,
    async (d) => {
      if (admins.length === 0) {
        tally.add("noTeamRecipient");
        return;
      }
      const key = declineEscalationKey(d.tripBoatId, d.declinedAt);
      const alert = escalationAlert(d, key);
      let went = false;
      for (const address of admins) {
        const result = await sendMessage({
          dedupeKey: recipientKey(key, address),
          channel: "EMAIL",
          template: "team.alert",
          data: alert,
          to: { address },
          audience: "team",
          links: { tripId: d.tripId },
        });
        if (result !== "duplicate") went = true;
        tally.sent(result);
      }
      if (went) tally.add("escalated");
    }
  );
  return tally.result();
}
