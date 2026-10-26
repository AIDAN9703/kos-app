import "server-only";

import { cache } from "react";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { buildNeedsYouRows, forBroker } from "./domain/needs-you";
import { needsYouFacts } from "./queries/needs-you.reads";
import type { NeedsYouVM } from "./today.types";

/**
 * Needs you (PORTALS 9.1, 3.3): the one list behind Today's block, the hero's
 * Waiting on owners and Zelle to send, and the bell (GET
 * /api/admin/notifications). Any staff member may ask (trip:view):
 * - An admin sees every row, including owner pay to send, failed payouts,
 *   insurance and what failed (messages, Stripe events, job runs).
 * - A broker sees only the rows assigned to them: no owner pay, nothing
 *   admin-only, and never an owner's phone (forBroker, whatever the reads
 *   gave). Brokers have no bell yet (wave 5); the API is open to them.
 * Read once per request, so the hero and the block share it.
 */
export const getNeedsYou = cache(async (): Promise<NeedsYouVM> => {
  const user = await assertCan({ trip: ["view"] });
  const viewAll = can(user, { trip: ["view-all"] });
  const admin = viewAll && can(user, { trip: ["view-economics"], payout: ["view"] });
  const now = new Date();
  const policy = await getPolicy(db);
  const facts = await needsYouFacts(db, { userId: user.id, viewAll }, now, policy, {
    economics: can(user, { trip: ["view-economics"] }),
    admin,
  });
  const rows = buildNeedsYouRows(facts, {
    now,
    base: viewAll ? "/admin" : "/brokers",
    notConfirmedAlertHours: policy.notConfirmedAlertHours,
    quoteHoldHours: policy.quoteHoldHours,
    timezone: DEFAULT_TIMEZONE,
  });
  return {
    viewerUserId: user.id,
    generatedAt: now,
    rows: viewAll ? rows : forBroker(rows, user.id),
  };
});
