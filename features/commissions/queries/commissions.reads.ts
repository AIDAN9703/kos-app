import { and, asc, eq, gte, inArray, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { brokers, commissions, tripFigures, trips, users } from "@/database/schema";
import { sailing, type SailScope } from "@/features/money/queries/finance.reads";
import { firstStartSql, tripTimezoneSql, uniqueIds } from "@/features/trips/queries/trip-sql";
import type { LocalDate } from "@/shared/domain/local-time";
import type {
  CommissionBasis,
  CommissionPaidVia,
  CommissionStatus,
  TripStage,
} from "@/shared/domain/values";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { isBrokerSql } from "./brokers.reads";

/**
 * The trip as its commission sees it: the stage, and the broker who earns it
 * at what rate: whoever the trip is assigned to, when they're a broker
 * (isBrokerSql).
 */
export async function getCommissionTrip(
  q: Queryable,
  tripId: string
): Promise<{
  stage: TripStage;
  broker: { brokerId: string; name: string; rateBps: number | null } | null;
} | null> {
  if (!isUuid(tripId)) return null;
  const [row] = await q
    .select({
      stage: trips.stage,
      brokerId: brokers.id,
      name: brokers.name,
      rateBps: brokers.defaultCommissionBps,
    })
    .from(trips)
    .leftJoin(users, eq(users.id, trips.staffUserId))
    .leftJoin(brokers, and(eq(brokers.userId, users.id), isBrokerSql))
    .where(eq(trips.id, tripId));
  if (!row) return null;
  return {
    stage: row.stage,
    broker:
      row.brokerId !== null && row.name !== null
        ? { brokerId: row.brokerId, name: row.name, rateBps: row.rateBps }
        : null,
  };
}

/** Broker names by id, for the history's words. */
export async function getBrokerNames(q: Queryable, ids: string[]): Promise<Map<string, string>> {
  const list = uniqueIds(ids);
  if (list.length === 0) return new Map();
  const rows = await q
    .select({ id: brokers.id, name: brokers.name })
    .from(brokers)
    .where(inArray(brokers.id, list));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Which trip and broker each commission is on (before their trips are locked). */
export async function getCommissionOwners(
  q: Queryable,
  ids: string[]
): Promise<{ id: string; tripId: string; brokerId: string }[]> {
  const list = uniqueIds(ids).filter(isUuid);
  if (list.length === 0) return [];
  return q
    .select({ id: commissions.id, tripId: commissions.tripId, brokerId: commissions.brokerId })
    .from(commissions)
    .where(inArray(commissions.id, list));
}

/** One commission with its trip and broker: a line of Money > Commissions or a broker's Earnings. */
export interface CommissionLineRow {
  id: string;
  tripId: string;
  tripNumber: number;
  stage: TripStage;
  timezone: string;
  /** The first boat still on the trip, and when it starts. */
  boatName: string | null;
  startsAt: Date | null;
  brokerId: string;
  brokerName: string;
  isTeam: boolean;
  /** The broker's own rate today (a booked trip keeps the rate frozen on its row). */
  brokerRateBps: number | null;
  zelleContact: string | null;
  status: CommissionStatus;
  rateBps: number | null;
  basis: CommissionBasis;
  amountCents: number;
  lockedAt: Date | null;
  payableOn: LocalDate | null;
  paidAt: Date | null;
  paidVia: CommissionPaidVia | null;
  reference: string | null;
  /** What the trip's stored figures say; null until they're worked out. */
  figures: {
    grossCents: number;
    taxCents: number;
    kosKeepsCents: number;
    lastEndAt: Date | null;
  } | null;
}

const firstBoatNameSql: SQL<string | null> = sql<string | null>`(
  select b.name from trip_boat tb join boat b on b.id = tb.boat_id
   where tb.trip_id = "trip"."id" and tb.removed_at is null
   order by tb.starts_at, tb.id limit 1)`;

/**
 * Commissions by broker then payable day; cancelled ones never. With
 * `paidSince`, those still owed and those paid since; with `sail`, those on
 * the trips sailing in that scope; with `brokerId`, one broker's. Amounts are
 * the stored ones: commissionDue works out what each comes to, from the
 * trip's figures.
 */
export async function listCommissionLines(
  q: Queryable,
  o: { brokerId?: string; paidSince?: Date; sail?: SailScope }
): Promise<CommissionLineRow[]> {
  if (o.brokerId !== undefined && !isUuid(o.brokerId)) return [];
  return q
    .select({
      id: commissions.id,
      tripId: commissions.tripId,
      tripNumber: trips.number,
      stage: trips.stage,
      timezone: tripTimezoneSql,
      boatName: firstBoatNameSql,
      startsAt: firstStartSql,
      brokerId: commissions.brokerId,
      brokerName: brokers.name,
      isTeam: brokers.isTeam,
      brokerRateBps: brokers.defaultCommissionBps,
      zelleContact: brokers.zelleContact,
      status: commissions.status,
      rateBps: commissions.rateBps,
      basis: commissions.basis,
      amountCents: commissions.amountCents,
      lockedAt: commissions.lockedAt,
      payableOn: commissions.payableOn,
      paidAt: commissions.paidAt,
      paidVia: commissions.paidVia,
      reference: commissions.reference,
      // grossCents first: drizzle reads the object as null when its first column is.
      figures: {
        grossCents: tripFigures.grossCents,
        taxCents: tripFigures.taxCents,
        kosKeepsCents: tripFigures.kosKeepsCents,
        lastEndAt: tripFigures.lastEndAt,
      },
    })
    .from(commissions)
    .innerJoin(trips, eq(trips.id, commissions.tripId))
    .innerJoin(brokers, eq(brokers.id, commissions.brokerId))
    .leftJoin(tripFigures, eq(tripFigures.tripId, commissions.tripId))
    .where(
      and(
        ne(commissions.status, "CANCELLED"),
        o.paidSince
          ? or(eq(commissions.status, "OWED"), gte(commissions.paidAt, o.paidSince))
          : undefined,
        // Trips with figures only, as sailTotals counts: all time has no sail day to drop the rest.
        o.sail ? and(isNotNull(tripFigures.tripId), sailing(o.sail)) : undefined,
        o.brokerId !== undefined ? eq(commissions.brokerId, o.brokerId) : undefined
      )
    )
    .orderBy(asc(brokers.name), asc(brokers.id), asc(commissions.payableOn), asc(trips.number));
}
