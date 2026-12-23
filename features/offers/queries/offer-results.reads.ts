import { and, count, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Queryable } from "@/database/client";
import { customers, tripFigures, tripLines, trips } from "@/database/schema";
import { BOOKED_STAGES } from "@/shared/domain/values";
import { sumCents, tripTotalCents, type Cents } from "@/shared/money";
import type { OfferMoney, OfferTripRow } from "../offer.types";

/**
 * What an offer brought in. Apart from offers.reads.ts because it reads trip_figures, which
 * reports and never decides (ARCHITECTURE 2, R1): nothing that books, prices or claims may import
 * it. Not access-checked: it shows guests' trips and what KOS keeps, so the door decides who may
 * see it.
 */

const sumOf = (column: AnyPgColumn) => sql<number>`coalesce(sum(${column}), 0)`.mapWith(Number);

/** The offer's booked trips added up: a trip has one code line at most (trip_line_one_offer_idx). */
export async function offerMoney(q: Queryable, offerId: string): Promise<OfferMoney> {
  const [row] = await q
    .select({
      codeLinesCents: sumOf(tripLines.amountCents),
      bookedCents: sumOf(tripFigures.grossCents),
      kosKeepsCents: sumOf(tripFigures.kosKeepsCents),
    })
    .from(trips)
    .innerJoin(tripFigures, eq(tripFigures.tripId, trips.id))
    .leftJoin(tripLines, and(eq(tripLines.tripId, trips.id), eq(tripLines.offerId, offerId)))
    .where(and(eq(trips.offerId, offerId), inArray(trips.stage, [...BOOKED_STAGES])));
  return {
    guestsSavedCents: 0 - row.codeLinesCents,
    bookedCents: row.bookedCents,
    kosKeepsCents: row.kosKeepsCents,
  };
}

/** The trips booked with any code since then, and what they come to. */
export async function bookedWithCodes(
  q: Queryable,
  since: Date
): Promise<{ trips: number; bookedCents: Cents }> {
  const [row] = await q
    .select({ trips: count(), bookedCents: sumOf(tripFigures.grossCents) })
    .from(trips)
    .leftJoin(tripFigures, eq(tripFigures.tripId, trips.id))
    .where(
      and(
        isNotNull(trips.offerId),
        inArray(trips.stage, [...BOOKED_STAGES]),
        gte(trips.bookedAt, since)
      )
    );
  return row;
}

/**
 * Every trip with the offer, in any stage, the newest first. An Instant Book still in checkout is
 * left out, as in every list, though it counts as used. The totals come from the trips' own lines.
 */
export async function listOfferTrips(q: Queryable, offerId: string): Promise<OfferTripRow[]> {
  const rows = await q
    .select({
      tripId: trips.id,
      number: trips.number,
      guestName: customers.name,
      stage: trips.stage,
      createdAt: trips.createdAt,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(and(eq(trips.offerId, offerId), eq(trips.hiddenUntilPaid, false)))
    .orderBy(desc(trips.createdAt), desc(trips.number));
  if (rows.length === 0) return [];
  const lines = await q
    .select({
      tripId: tripLines.tripId,
      amountCents: tripLines.amountCents,
      offerId: tripLines.offerId,
    })
    .from(tripLines)
    .where(
      inArray(
        tripLines.tripId,
        rows.map((r) => r.tripId)
      )
    );
  return rows.map((r) => {
    const mine = lines.filter((l) => l.tripId === r.tripId);
    const code = mine.filter((l) => l.offerId === offerId).map((l) => l.amountCents);
    return { ...r, savedCents: 0 - sumCents(code), totalCents: tripTotalCents(mine) };
  });
}
