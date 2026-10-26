import "server-only";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { listTimeline } from "@/features/history/queries/events.reads";
import { ownerOkDue } from "@/features/reports/domain/needs-you";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { AccessDenied } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import type { OwnerFaceExtras } from "./people.types";
import { listOwnerWaiting } from "./queries/people.reads";

/**
 * The owner face (PORTALS 9.7, /admin/people/owners/[id]). The owner's
 * record, boats, payouts and team come from the owner-accounts and
 * owner-payouts doors; this adds what only the face shows: the boats on
 * upcoming trips that wait for the owner's OK (the rows Needs you asks
 * about: ownerOkDue), and the owner's timeline.
 */
export async function getOwnerFaceExtras(accountId: string): Promise<OwnerFaceExtras> {
  await assertCan({ owner: ["view"], trip: ["view-all"] });
  if (!isUuid(accountId)) throw new AccessDenied("Owner not found", 404);
  const now = new Date();
  const { notConfirmedAlertHours } = await getPolicy(db);
  const waiting = (await listOwnerWaiting(db, accountId, now)).filter((w) =>
    ownerOkDue(w, now, notConfirmedAlertHours)
  );
  const timeline = await listTimeline(db, { ownerAccountId: accountId }, 100);
  return {
    waiting: waiting.map((w) => ({
      tripId: w.tripId,
      tripRef: formatTripRef(w.tripNumber),
      tripBoatId: w.tripBoatId,
      stage: w.stage,
      boatName: w.boatName,
      startsAt: w.startsAt,
      endsAt: w.endsAt,
      timezone: w.timezone,
      guestCount: w.guestCount,
      occasion: w.occasion,
    })),
    timeline,
  };
}
