import "server-only";

import { cache } from "react";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { cronsRunHere } from "@/features/jobs/schedule";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { portalCan, type StaffPortal } from "@/features/trips/staff-portal";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import {
  buildNeedsYouRows,
  forBroker,
  waitingForSuperAdmin,
  waitingOnOwners,
} from "./domain/needs-you";
import { needsYouFacts } from "./queries/needs-you.reads";
import type { NeedsYouVM } from "./today.types";

/**
 * Needs you (PORTALS 9.1, 3.3): the one list behind Today's block, the hero's
 * Waiting on owners and Zelle to send, and the bell (GET
 * /api/admin/notifications). Any staff member may ask (trip:view):
 * - An admin sees every row, including owner pay to send, failed payouts,
 *   insurance and what failed (messages, Stripe events, job runs), and, where
 *   the schedule runs the jobs (cronsRunHere), a job that didn't run.
 * - A broker sees only the rows about their own trips and leads that they
 *   can act on themselves (forBroker's BROKER_TYPES, whatever the reads
 *   gave): no owners, captains, payments or the system, never an owner's
 *   phone, and "the owner" for every owner's name (5.1).
 * - Refunds and owner payouts are a super admin's: anyone else sees those
 *   rows waiting for one, with no button (waitingForSuperAdmin).
 * The portal is a lens, as on the trip page (portalCan): the broker portal's
 * bell gives an admin who is also a broker the broker's list, with links that
 * stay under /brokers. Today and the admin's bell read the admin portal.
 * Read once per request, so the hero and the block share it.
 */
export const getNeedsYou = cache(async (portal: StaffPortal = "admin"): Promise<NeedsYouVM> => {
  const user = await assertCan({ trip: ["view"] });
  const can = (request: Parameters<typeof portalCan>[2]) => portalCan(user, portal, request);
  const viewAll = can({ trip: ["view-all"] });
  const admin = viewAll && can({ trip: ["view-economics"], payout: ["view"] });
  const now = new Date();
  const policy = await getPolicy(db);
  const facts = await needsYouFacts(db, { userId: user.id, viewAll }, now, policy, {
    economics: can({ trip: ["view-economics"] }),
    admin,
    cronsScheduled: cronsRunHere(),
  });
  const rows = buildNeedsYouRows(facts, {
    now,
    base: viewAll ? "/admin" : "/brokers",
    notConfirmedAlertHours: policy.notConfirmedAlertHours,
    quoteHoldHours: policy.quoteHoldHours,
    timezone: DEFAULT_TIMEZONE,
    seesOwners: viewAll,
  });
  return {
    viewerUserId: user.id,
    generatedAt: now,
    rows: waitingForSuperAdmin(viewAll ? rows : forBroker(rows, user.id), {
      refund: can({ payment: ["refund"] }),
      payOut: can({ payout: ["manage"] }),
    }),
    waitingOnOwners: waitingOnOwners(
      viewAll ? facts.gaps : facts.gaps.filter((g) => g.assignee?.userId === user.id),
      { now, notConfirmedAlertHours: policy.notConfirmedAlertHours }
    ),
  };
});
