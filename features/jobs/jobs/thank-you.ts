import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { sendMessage } from "@/features/messaging/send";
import { getTripEmailData } from "@/features/trips/queries/trip-views.reads";
import { getTrip, tripsNeedingWork } from "@/features/trips/queries/trips.reads";
import type { JobResult } from "../job.types";
import { forEachItem, JobTally, uniqueWork } from "./tally";
import { thankYouStill } from "./windows";

/**
 * Where the thank-you asks for a review. Optional: without GUEST_REVIEW_URL the
 * email thanks the guest and asks for nothing.
 */
function reviewUrl(): string | null {
  return process.env.GUEST_REVIEW_URL?.trim() || null;
}

/**
 * guest.thank_you, with a review request, for Completed trips (not no-shows)
 * that ended 1 to 3 days ago, from 10:00 local. Once per trip. The window and
 * the key are tripsNeedingWork's; this re-checks the trip.
 */
export async function thankYouEmails(now: Date): Promise<JobResult> {
  const tally = new JobTally("thank-you", ["candidates", "notDue", "noEmail"]);
  const policy = await getPolicy(db);
  const work = uniqueWork(await tripsNeedingWork(db, "thank_you", now, policy));
  tally.add("candidates", work.length);

  await forEachItem(
    work,
    tally,
    (w) => `trip ${w.tripId}`,
    async ({ tripId, dueKey }) => {
      const trip = await getTrip(db, tripId);
      if (!trip || !thankYouStill({ tripId, dueKey, stage: trip.stage, noShow: trip.noShow })) {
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
          template: "guest.thank_you",
          data: { trip: email, reviewUrl: reviewUrl() },
          to: { address: email.customerEmail, name: email.customerName },
          audience: "guest",
          links: { customerId: trip.customerId, tripId },
        })
      );
    }
  );
  return tally.result();
}
