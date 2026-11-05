import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { brokers, customers, trips } from "@/database/schema";
import { firstStartSql, tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import type { TripStage } from "@/shared/domain/values";

/**
 * A broker's Clients (rule 13.3): the customers linked to their broker
 * record, and their trips with that broker. A login with no broker record
 * has none.
 */

/** This login's clients, by name. */
export async function listClients(
  q: Queryable,
  userId: string
): Promise<{ id: string; name: string; email: string | null; phone: string | null }[]> {
  return q
    .select({
      id: customers.id,
      name: customers.name,
      email: customers.email,
      phone: customers.phone,
    })
    .from(customers)
    .innerJoin(brokers, eq(brokers.id, customers.brokerId))
    .where(eq(brokers.userId, userId))
    .orderBy(asc(customers.name), asc(customers.id));
}

export interface ClientTripRow {
  tripId: string;
  number: number;
  customerId: string;
  stage: TripStage;
  startsAt: Date | null;
  timezone: string;
  /** The first boat still on it. */
  boatName: string | null;
}

/** These customers' trips assigned to this login, the broker's own (never a hidden Instant Book). */
export async function listClientTrips(
  q: Queryable,
  userId: string,
  customerIds: readonly string[]
): Promise<ClientTripRow[]> {
  if (customerIds.length === 0) return [];
  return q
    .select({
      tripId: trips.id,
      number: trips.number,
      customerId: trips.customerId,
      stage: trips.stage,
      startsAt: firstStartSql,
      timezone: tripTimezoneSql,
      boatName: sql<string | null>`(
        select b.name from trip_boat tb join boat b on b.id = tb.boat_id
         where tb.trip_id = "trip"."id" and tb.removed_at is null
         order by tb.starts_at, tb.sort_order
         limit 1)`,
    })
    .from(trips)
    .where(
      and(
        inArray(trips.customerId, [...customerIds]),
        eq(trips.staffUserId, userId),
        eq(trips.hiddenUntilPaid, false)
      )
    );
}
