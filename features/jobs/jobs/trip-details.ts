import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { sendMessage } from "@/features/messaging/send";
import { getTripBoats } from "@/features/trips/queries/trip-boats.reads";
import { getTripEmailData } from "@/features/trips/queries/trip-views.reads";
import { getTrip, tripsNeedingWork } from "@/features/trips/queries/trips.reads";
import type { JobResult } from "../job.types";
import { forEachItem, JobTally, uniqueWork } from "./tally";
import { tripDetailsStill } from "./windows";

/**
 * guest.trip_details for each boat starting within 48 hours, from 9:00
 * region-local: where, when, what to bring, and that gratuity isn't included
 * (rules 14, 4.3). Once per trip boat and start time, so a reschedule sends
 * the new details. The window and the key are tripsNeedingWork's (one item
 * per boat); this re-checks the trip and the boat.
 */
export async function tripDetailsEmails(now: Date): Promise<JobResult> {
  const tally = new JobTally("trip-details", ["candidates", "notDue", "noEmail"]);
  const policy = await getPolicy(db);
  const work = uniqueWork(await tripsNeedingWork(db, "trip_details", now, policy));
  tally.add("candidates", work.length);

  await forEachItem(
    work,
    tally,
    (w) => `trip boat ${w.tripBoatId ?? `of trip ${w.tripId}`}`,
    async ({ tripId, tripBoatId, dueKey }) => {
      const trip = await getTrip(db, tripId);
      const boat = (await getTripBoats(db, tripId)).find((b) => b.id === tripBoatId);
      if (!trip || !boat || !tripDetailsStill({ dueKey, stage: trip.stage, boat })) {
        tally.add("notDue");
        return;
      }
      const email = await getTripEmailData(db, tripId);
      if (!email.customerEmail) {
        tally.add("noEmail");
        return;
      }
      tally.sent(
        await sendMessage({
          dedupeKey: dueKey,
          channel: "EMAIL",
          template: "guest.trip_details",
          data: { trip: email, tripBoatId: boat.id },
          to: { address: email.customerEmail, name: email.customerName },
          audience: "guest",
          links: { customerId: trip.customerId, tripId },
        })
      );
    }
  );
  return tally.result();
}
