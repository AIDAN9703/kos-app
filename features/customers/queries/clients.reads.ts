import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { brokers, customers, trips } from "@/database/schema";
import { tripPaidState } from "@/features/pipeline/domain/row-words";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { firstStartSql, tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { TripStage } from "@/shared/domain/values";
import { tripMoney } from "@/shared/money";
import type { ClientRow } from "../customer.types";
import { nextOrLatestTrip } from "../domain/clients";

/**
 * A broker's Clients (rule 13.3): the customers linked to their broker
 * record, and their trips with that broker. A login with no broker record
 * has none.
 */

interface Client {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}

const clientColumns = {
  id: customers.id,
  name: customers.name,
  email: customers.email,
  phone: customers.phone,
};

/** This login's clients, by name (the broker's own Clients). */
export async function listClients(q: Queryable, userId: string): Promise<Client[]> {
  return q
    .select(clientColumns)
    .from(customers)
    .innerJoin(brokers, eq(brokers.id, customers.brokerId))
    .where(eq(brokers.userId, userId))
    .orderBy(asc(customers.name), asc(customers.id));
}

interface ClientTripRow {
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
async function listClientTrips(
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

/**
 * Each client as the Clients lists show them: how to reach them, how many
 * trips they have with the broker (assigned to `userId`, their login; none
 * when there's no login), and the next one (or else the latest) with
 * whether the guest has paid on it, in the Trips list's words. Never
 * commission.
 */
export async function clientRows(
  q: Queryable,
  userId: string | null,
  clients: readonly Client[],
  now: Date
): Promise<ClientRow[]> {
  const theirTrips = userId
    ? await listClientTrips(
        q,
        userId,
        clients.map((c) => c.id)
      )
    : [];
  const shown = clients.map((c) => {
    const theirs = theirTrips.filter((t) => t.customerId === c.id);
    return { client: c, count: theirs.length, trip: nextOrLatestTrip(theirs, now) };
  });
  const facts = await loadTripMoneyFacts(
    q,
    shown.flatMap((s) => (s.trip ? [s.trip.tripId] : []))
  );
  return shown.map(({ client, count: tripCount, trip }) => {
    const f = trip ? facts.get(trip.tripId) : undefined;
    return {
      customerId: client.id,
      name: client.name,
      email: client.email,
      phone: client.phone,
      trips: tripCount,
      trip: trip && {
        tripId: trip.tripId,
        ref: formatTripRef(trip.number),
        stage: trip.stage,
        boatName: trip.boatName,
        startsAt: trip.startsAt,
        timezone: trip.timezone,
        paid: f ? tripPaidState(trip.stage, tripMoney(f, localDate(now, trip.timezone))) : null,
      },
    };
  });
}

/**
 * A broker's clients for the team (their person page): keyed on the broker
 * record, so a record whose login was deleted still lists its clients. At
 * most `limit` rows by name, and how many there are in all. Their trips are
 * the ones assigned to `userId`, the record's login.
 */
export async function listClientRowsOfBroker(
  q: Queryable,
  o: { brokerId: string; userId: string | null },
  now: Date,
  limit = 50
): Promise<{ rows: ClientRow[]; total: number }> {
  const clients = await q
    .select(clientColumns)
    .from(customers)
    .where(eq(customers.brokerId, o.brokerId))
    .orderBy(asc(customers.name), asc(customers.id))
    .limit(limit);
  const [{ total }] = await q
    .select({ total: count() })
    .from(customers)
    .where(eq(customers.brokerId, o.brokerId));
  return { rows: await clientRows(q, o.userId, clients, now), total: Number(total) };
}
