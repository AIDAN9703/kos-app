import "server-only";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { boatFigures } from "@/features/reports/domain/report-figures";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { listTripIds } from "@/features/trips/queries/trips.reads";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import { addDays, localDate, startOfLocalDay } from "@/shared/domain/local-time";
import { OPEN_STAGES } from "@/shared/domain/values";
import { SEE_ECONOMICS } from "@/shared/lib/auth/money-access";
import { AccessDenied } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import type { BoatPageExtras } from "./boat-page.types";
import { listBoatTripBoatsIn, saleMovesOwnerPay } from "./queries/boat-page.reads";

/** The boat page's Trips block: this many of the next ones. */
const NEXT_TRIPS = 5;

/**
 * The boat page's header figures and its Trips block (PORTALS 9.8). The
 * year is the boat's own calendar year, on its clock. Guests' names are on
 * it, so it needs trip:view-all as well as boat:edit (admins). What KOS
 * keeps is blank without trip:view-economics. Whether a sale of the boat
 * would move owner pay (a yes or no) decides if Set owner is offered to a
 * role without owner:move-boats.
 */
export async function getBoatPageExtras(boatId: string, timezone: string): Promise<BoatPageExtras> {
  const user = await assertCan({ boat: ["edit"], trip: ["view-all"] });
  if (!isUuid(boatId)) throw new AccessDenied("That boat doesn't exist.", 404);
  const now = new Date();
  const year = Number(localDate(now, timezone).slice(0, 4));
  const from = startOfLocalDay(`${year}-01-01`, timezone);
  const to = startOfLocalDay(addDays(`${year}-12-31`, 1), timezone);

  const places = await listBoatTripBoatsIn(db, boatId, { from, to });
  const facts = await loadTripMoneyFacts(
    db,
    places.map((p) => p.tripId)
  );
  const figures = boatFigures([...facts.values()], new Set(places.map((p) => p.tripBoatId)));

  const next = await listTripIds(
    db,
    { boatId, from: now, stages: [...OPEN_STAGES], sort: "start", page: 1, pageSize: NEXT_TRIPS },
    { userId: user.id, viewAll: true }
  );
  const nextTrips =
    next.ids.length > 0 ? await getBoardRows(db, next.ids, now, await getPolicy(db)) : [];
  return {
    year: { ...figures, kosKeepsCents: can(user, SEE_ECONOMICS) ? figures.kosKeepsCents : null },
    nextTrips,
    nextTripsTotal: next.total,
    saleMovesOwnerPay: await saleMovesOwnerPay(db, boatId, now),
  };
}
