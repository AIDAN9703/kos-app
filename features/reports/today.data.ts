import "server-only";

import { cache } from "react";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { departureDays, moneyLines, nextDepartureLabel } from "./domain/today";
import { departures, departureWindow, recentMoneyMoves } from "./queries/today.reads";
import type { NextSevenDaysVM, RecentMoneyVM } from "./today.types";

/**
 * Today's other blocks (PORTALS 9.1). Admins only: every trip
 * (trip:view-all), and Recent money shows owner payouts, which are the
 * company's economics. Each is read once per request.
 */

const DAYS = 7;
/** Recent money shows this many moves (phones the first five), so only these are read. */
const MONEY_LINES = 8;

/** Booked boats leaving today through the sixth day after, by day, with their readiness. */
export const getNextSevenDays = cache(async (): Promise<NextSevenDaysVM> => {
  await assertCan({ trip: ["view-all"] });
  const now = new Date();
  const { from, to } = departureWindow(now, DAYS);
  const rows = await departures(db, from, to, now);
  const { notConfirmedAlertHours } = await getPolicy(db);
  return {
    days: departureDays(rows, now, { days: DAYS, notConfirmedAlertHours }),
    nextDeparture: nextDepartureLabel(rows, now),
  };
});

/** Payments in, refunds and owner payouts out, newest first, signed. */
export const getRecentMoney = cache(async (): Promise<RecentMoneyVM> => {
  await assertCan({ trip: ["view-all", "view-economics"] });
  return moneyLines(await recentMoneyMoves(db, MONEY_LINES), MONEY_LINES);
});
