import "server-only";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { timelineForViewer } from "@/features/history/domain/timeline-for-viewer";
import { listTimeline } from "@/features/history/queries/events.reads";
import {
  answersForOwner,
  canAskAgain,
  ownerJob,
  ownerLineWords,
} from "@/features/trips/domain/owner-job";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { moneyLens } from "@/shared/lib/auth/money-access";
import { AccessDenied } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import type { OwnerFaceExtras } from "./people.types";
import { listOwnerWaiting } from "./queries/people.reads";

/**
 * The owner face (PORTALS 9.7, /admin/directory/owners/[id]). The owner's
 * record, boats, payouts and team come from the owner-accounts and
 * owner-payouts doors; this adds what only the face shows: the boats on
 * upcoming trips that wait for the owner's answer (ownerJob: asked, overdue,
 * never asked, or under 3 hours to go), with Ask again and Answer for, and
 * the owner's timeline, with only the money the viewer may see
 * (timelineForViewer: payouts and payout details need payout:view, owner
 * nets and owner pay the economics, and a message to the owner reads as its
 * template's label for anyone without them).
 */
export async function getOwnerFaceExtras(accountId: string): Promise<OwnerFaceExtras> {
  const me = await assertCan({ owner: ["view"], trip: ["view-all"] });
  if (!isUuid(accountId)) throw new AccessDenied("Owner not found", 404);
  const now = new Date();
  const { notConfirmedAlertHours } = await getPolicy(db);
  const waiting = (await listOwnerWaiting(db, accountId, now)).flatMap((w) => {
    const facts = { ...w, ownerIsHouse: w.isHouse, ownerOk: false };
    const job = ownerJob(facts, now, notConfirmedAlertHours);
    if (!answersForOwner(job)) return [];
    const status = ownerLineWords({
      job,
      ownerIsHouse: w.isHouse,
      ownerConfirmedAt: null,
      ownerAnsweredVia: null,
      askedAt: w.askedAt,
      holdExpiresAt: null,
      open: true,
      now,
      timezone: w.timezone,
    });
    return [{ w, status, canAsk: canAskAgain(job, w.isHouse) }];
  });
  const timeline = timelineForViewer(
    await listTimeline(db, { ownerAccountId: accountId }, 100),
    moneyLens((request) => can(me, request))
  );
  return {
    waiting: waiting.map(({ w, status, canAsk }) => ({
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
      status: status.text,
      late: status.tone === "late",
      canAskAgain: canAsk,
      fleet: w.isHouse,
    })),
    timeline,
  };
}
