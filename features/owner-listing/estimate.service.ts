import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/database/client";
import { boatRates, boats } from "@/database/schema";
import { estimateGroupFor, type ComparableBoat } from "./estimate";

/**
 * Live boats' 4, 6 and 8-hour guest prices (their boat_rate rows), for the
 * earnings estimate. Only what the public boat pages already show (type,
 * length, prices). The estimate works in dollars.
 */
export async function getComparableBoats(): Promise<ComparableBoat[]> {
  const price = (hours: number) =>
    sql<number>`max(${boatRates.guestPriceCents}) filter (where ${boatRates.quantity} = ${hours})`.mapWith(
      Number
    );
  const rows = await db
    .select({
      category: boats.category,
      lengthFt: boats.lengthFt,
      p4: price(4),
      p6: price(6),
      p8: price(8),
    })
    .from(boats)
    .innerJoin(boatRates, eq(boatRates.boatId, boats.id))
    .where(
      and(
        eq(boats.active, true),
        eq(boatRates.isActive, true),
        eq(boatRates.unit, "HOUR"),
        inArray(boatRates.quantity, [4, 6, 8]),
        sql`${boats.lengthFt} between 12 and 250`
      )
    )
    .groupBy(boats.id, boats.category, boats.lengthFt);

  const dollars = (cents: number) => Math.round((Number(cents) || 0) / 100);
  return rows.map((r) => [
    estimateGroupFor(r.category),
    r.lengthFt,
    dollars(r.p4),
    dollars(r.p6),
    dollars(r.p8),
  ]);
}
