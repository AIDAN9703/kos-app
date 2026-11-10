import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boatMakes,
  boatModels,
  boats,
  brokers,
  commissions,
  events,
  ownerAccounts,
  ownerPayouts,
  tripBoats,
  users,
} from "@/database/schema";
import type { PayoutStatus } from "@/shared/domain/values";
import { isBrokerSql } from "@/features/commissions/queries/brokers.reads";
import { standingRelease } from "@/features/owner-payouts/domain/release";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { ownerDateTakenAtSql } from "./trip-sql";

/**
 * What the trip page shows beyond getTripPageData (PORTALS 9.3, 8.1): each
 * boat's make and model ("Azimut 55"), its owner's phone and how they're
 * paid (the owner line, Owner gets), the owner payouts made on it (paid
 * Nov 9) and whether a super admin released its pay, and the broker the trip is assigned to with their rate (the
 * commission line): its assignee, when they're a broker (isBrokerSql). Also
 * the name of each broker with a commission on the trip, for the admins'
 * commission line when it's another broker's.
 */
export interface TripPageExtras {
  /** By trip boat id. */
  boats: Map<
    string,
    {
      ownerAccountId: string;
      ownerPhone: string | null;
      payoutMethod: "STRIPE" | "ZELLE" | null;
      /** When a super admin released its pay, while that stands (standingRelease). */
      releasedAt: Date | null;
      /** "Azimut 55", or null when the boat has no make on file. */
      model: string | null;
      /** A late yes that found the date taken (trip.owner_date_taken), or null. */
      dateTakenAt: Date | null;
      payouts: { amountCents: number; reversedCents: number; status: PayoutStatus; paidAt: Date | null }[];
    }
  >;
  broker: {
    id: string;
    name: string;
    userId: string | null;
    defaultCommissionBps: number | null;
  } | null;
  /** By broker id: the brokers with a commission on the trip. */
  commissionBrokers: Map<string, string>;
}

export async function getTripPageExtras(
  q: Queryable,
  tripId: string,
  staffUserId: string | null
): Promise<TripPageExtras> {
  const out: TripPageExtras = { boats: new Map(), broker: null, commissionBrokers: new Map() };
  if (!isUuid(tripId)) return out;
  const rows = await q
    .select({
      tripBoatId: tripBoats.id,
      ownerAccountId: tripBoats.ownerAccountId,
      ownerPhone: ownerAccounts.contactPhone,
      payoutMethod: ownerAccounts.payoutMethod,
      ownerPayReleasedAt: tripBoats.ownerPayReleasedAt,
      ownerPaySetAt: tripBoats.ownerPaySetAt,
      make: boatMakes.name,
      model: boatModels.name,
      dateTakenAt: ownerDateTakenAtSql,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .leftJoin(boatMakes, eq(boatMakes.id, boats.makeId))
    .leftJoin(boatModels, and(eq(boatModels.id, boats.modelId), eq(boatModels.makeId, boats.makeId)))
    .where(eq(tripBoats.tripId, tripId));
  const ids = rows.map((r) => r.tripBoatId);
  const payouts =
    ids.length === 0
      ? []
      : await q
          .select({
            tripBoatId: ownerPayouts.tripBoatId,
            amountCents: ownerPayouts.amountCents,
            reversedCents: ownerPayouts.reversedCents,
            status: ownerPayouts.status,
            paidAt: ownerPayouts.paidAt,
          })
          .from(ownerPayouts)
          .where(inArray(ownerPayouts.tripBoatId, ids))
          .orderBy(asc(ownerPayouts.createdAt), asc(ownerPayouts.id));
  for (const r of rows) {
    out.boats.set(r.tripBoatId, {
      ownerAccountId: r.ownerAccountId,
      ownerPhone: r.ownerPhone?.trim() || null,
      payoutMethod: r.payoutMethod ?? null,
      releasedAt: standingRelease(r),
      model: [r.make, r.model].filter(Boolean).join(" ") || null,
      dateTakenAt: r.dateTakenAt,
      payouts: payouts
        .filter((p) => p.tripBoatId === r.tripBoatId)
        .map(({ tripBoatId: _t, ...p }) => p),
    });
  }

  if (staffUserId && isUuid(staffUserId)) {
    const [broker] = await q
      .select({
        id: brokers.id,
        name: brokers.name,
        userId: brokers.userId,
        defaultCommissionBps: brokers.defaultCommissionBps,
      })
      .from(brokers)
      .innerJoin(users, eq(users.id, brokers.userId))
      .where(and(eq(brokers.userId, staffUserId), isBrokerSql))
      .limit(1);
    out.broker = broker ?? null;
  }
  const named = await q
    .selectDistinct({ id: brokers.id, name: brokers.name })
    .from(commissions)
    .innerJoin(brokers, eq(brokers.id, commissions.brokerId))
    .where(eq(commissions.tripId, tripId));
  out.commissionBrokers = new Map(named.map((b) => [b.id, b.name]));
  return out;
}

/**
 * The brokers on this trip or lead other than `userId`: who acted on it, had
 * it assigned to them, or have a commission on the trip. Each one's login
 * name and email and record name, the ways its history names them, for a
 * broker's view to hide (hideOtherBrokers).
 */
export async function getOtherBrokerNames(
  q: Queryable,
  subject: { tripId: string } | { inquiryId: string },
  userId: string
): Promise<string[]> {
  const tripId = "tripId" in subject ? subject.tripId : null;
  const id = "tripId" in subject ? subject.tripId : subject.inquiryId;
  if (!isUuid(id)) return [];
  const onIt = tripId ? eq(events.tripId, id) : eq(events.inquiryId, id);
  const column = sql.raw(tripId ? "e.trip_id" : "e.inquiry_id");
  const rows = await q
    .select({ login: users.name, email: users.email, record: brokers.name })
    .from(brokers)
    .innerJoin(users, eq(users.id, brokers.userId))
    .where(
      and(
        isBrokerSql,
        ne(users.id, userId),
        or(
          inArray(users.id, q.select({ id: events.actorUserId }).from(events).where(onIt)),
          sql`${users.id}::text in (
            select e.before->>'staffUserId' from event e where ${column} = ${id}
            union
            select e.after->>'staffUserId' from event e where ${column} = ${id})`,
          tripId
            ? inArray(brokers.id, q.select({ id: commissions.brokerId }).from(commissions).where(eq(commissions.tripId, tripId)))
            : undefined
        )
      )
    );
  return rows.flatMap((r) => [r.login, r.email, r.record]);
}
