import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { alertTeam } from "@/features/messaging/alerts";
import { confirmationGaps, type ConfirmationGap } from "@/features/trips/domain/confirmation";
import { captainClashTripBoatIds, getTripBoats } from "@/features/trips/queries/trip-boats.reads";
import { getTripEmailData } from "@/features/trips/queries/trip-views.reads";
import { getTrip, tripsNeedingWork } from "@/features/trips/queries/trips.reads";
import { tripSpan } from "@/shared/domain/trip-dates";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import type { JobResult } from "../job.types";
import { forEachItem, JobTally, uniqueWork } from "./tally";
import { notConfirmedStill } from "./windows";

/** "Needs the owner's OK and a captain", or another captain when theirs is on another trip then. */
function missingLabel(missing: ConfirmationGap["missing"], captainClash: boolean): string {
  const parts: string[] = missing.map((m) => (m === "OWNER_OK" ? "the owner's OK" : "a captain"));
  if (captainClash) parts.push("another captain (this one is on another trip then)");
  return `Needs ${parts.join(" and ")}`;
}

/**
 * Team alerts for RESERVED trips starting within not_confirmed_alert_hours
 * (rule 6.3), once per trip and start time: a reschedule alerts again. The
 * window and the key are tripsNeedingWork's; this re-checks the trip.
 */
export async function notConfirmedAlerts(now: Date): Promise<JobResult> {
  const tally = new JobTally("not-confirmed-alerts", ["candidates", "notDue", "noTeamRecipient"]);
  const policy = await getPolicy(db);
  const work = uniqueWork(await tripsNeedingWork(db, "not_confirmed", now, policy));
  tally.add("candidates", work.length);

  await forEachItem(
    work,
    tally,
    (w) => `trip ${w.tripId}`,
    async ({ tripId, dueKey }) => {
      const trip = await getTrip(db, tripId);
      const boats = await getTripBoats(db, tripId);
      const span = tripSpan(boats);
      if (
        !trip ||
        !notConfirmedStill({
          tripId,
          dueKey,
          stage: trip.stage,
          firstStartAt: span?.firstStartAt ?? null,
        })
      ) {
        tally.add("notDue");
        return;
      }
      const email = await getTripEmailData(db, tripId);
      const gaps = confirmationGaps(
        boats.map((b) => ({
          tripBoatId: b.id,
          removedAt: b.removedAt,
          ownerConfirmedAt: b.ownerConfirmedAt,
          captainUserId: b.captainUserId,
        }))
      );
      const missing = new Map(gaps.map((g) => [g.tripBoatId, g.missing]));
      const clashing = await captainClashTripBoatIds(
        db,
        boats.map((b) => b.id)
      );
      tally.alerted(
        await alertTeam({
          kind: "not_confirmed",
          subject: `${email.tripRef} isn't confirmed yet`,
          heading: "Trip not confirmed",
          lines: [
            { label: "Trip", value: email.tripRef },
            { label: "Guest", value: email.customerName },
            ...email.boats.map((b) => ({ label: b.name, value: b.localWhen })),
            ...boats
              .filter((b) => missing.has(b.id) || clashing.has(b.id))
              .map((b) => ({
                label: b.boatName,
                value: missingLabel(missing.get(b.id) ?? [], clashing.has(b.id)),
              })),
          ],
          note: "Every boat needs the owner's OK and a captain who's free before the trip is confirmed.",
          link: `${getBaseUrl()}/admin/trips/${tripId}`,
          tripId,
          dedupeKey: dueKey,
        })
      );
    }
  );
  return tally.result();
}
