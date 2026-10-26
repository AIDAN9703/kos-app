import { db } from "@/database/client";
import { startsTomorrow } from "@/features/crew/domain/captain-sheet";
import { listBookedCaptainedBoatsStarting } from "@/features/crew/queries/captain-sheet.reads";
import { sendCaptainNotice } from "@/features/crew/use-cases/captain-notices.flow";
import type { JobResult } from "../job.types";
import { dedupeKeys } from "./dedupe-keys";
import { forEachItem, JobTally } from "./tally";

const HOUR_MS = 3_600_000;

/**
 * captain.trip_tomorrow (PORTALS 10.1 row 25), from the daily job: each
 * captained boat of a booked trip (Reserved, Confirmed) that starts on the
 * local day after today gets its captain a reminder with the trip sheet, by
 * email and, when they take texts, by text. Once per trip boat, captain and
 * start: a new captain or a new time is reminded too. The next 48 hours hold
 * every region's tomorrow; nothing older is read, so a first run mails no history.
 */
export async function captainTomorrowNotices(now: Date): Promise<JobResult> {
  const tally = new JobTally("captain-tomorrow", ["candidates", "notTomorrow"]);
  const boats = await listBookedCaptainedBoatsStarting(
    db,
    now,
    new Date(now.getTime() + 48 * HOUR_MS)
  );
  tally.add("candidates", boats.length);

  await forEachItem(
    boats,
    tally,
    (b) => `trip boat ${b.tripBoatId}`,
    async (b) => {
      if (!b.captain || !startsTomorrow(b.startsAt, now, b.timezone)) {
        tally.add("notTomorrow");
        return;
      }
      const key = dedupeKeys.captainTomorrow(b.tripBoatId, b.captain.userId, b.startsAt);
      const sent = await sendCaptainNotice(
        { ...b, captain: b.captain },
        { template: "captain.trip_tomorrow" },
        key
      );
      for (const result of sent) tally.sent(result);
    }
  );
  return tally.result();
}
