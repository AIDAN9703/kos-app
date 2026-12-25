import { and, asc, eq, gt, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, customers, ownerAccounts, tripBoats, tripLines, trips } from "@/database/schema";
import type { BookedVia, OwnerAnswerVia, TripStage } from "@/shared/domain/values";
import { tripTotalCents } from "@/shared/money";
import { tripTimezoneSql, uniqueIds } from "./trip-sql";

/**
 * What owner confirmation reads about a trip boat (PORTALS 7): its owner and
 * how they're asked, the slot, the guest and their price, what the owner
 * would earn and where their answer stands. Not access-checked: the use
 * cases and doors decide who sees it.
 */
export interface OwnerAskFacts {
  tripBoatId: string;
  tripId: string;
  tripNumber: number;
  stage: TripStage;
  bookedVia: BookedVia;
  hiddenUntilPaid: boolean;
  staffUserId: string | null;
  /** When the trip became booked; null until it is. */
  bookedAt: Date | null;
  timezone: string;
  occasion: string | null;
  guestNotes: string | null;
  /** The guest as KOS has them (A2: owners and managers see these). */
  guestName: string;
  guestEmail: string | null;
  guestPhone: string | null;
  /** What KOS charges the guest for the whole trip (every line); null before it has a price. */
  guestPriceCents: number | null;
  boatId: string;
  boatName: string;
  boatImage: string | null;
  dockInfo: string | null;
  ownerAccountId: string;
  ownerName: string;
  ownerIsHouse: boolean;
  /** The owner's contact phone, for staff to call (never shown to brokers). */
  ownerPhone: string | null;
  /** The owner account agreed to texts (PORTALS 7.3). */
  ownerSmsConsentAt: Date | null;
  startsAt: Date;
  endsAt: Date;
  guestCount: number;
  pickupLocation: string | null;
  ownerPayCents: number | null;
  captainUserId: string | null;
  removedAt: Date | null;
  ownerAskedAt: Date | null;
  ownerAnswerDueAt: Date | null;
  ownerConfirmedAt: Date | null;
  ownerConfirmedByUserId: string | null;
  ownerDeclinedAt: Date | null;
  ownerDeclineReason: string | null;
  ownerAnsweredVia: OwnerAnswerVia | null;
}

const columns = {
  tripBoatId: tripBoats.id,
  tripId: trips.id,
  tripNumber: trips.number,
  stage: trips.stage,
  bookedVia: trips.bookedVia,
  hiddenUntilPaid: trips.hiddenUntilPaid,
  bookedAt: trips.bookedAt,
  staffUserId: trips.staffUserId,
  timezone: tripTimezoneSql,
  occasion: trips.occasion,
  guestNotes: trips.guestNotes,
  guestName: customers.name,
  guestEmail: customers.email,
  guestPhone: customers.phone,
  boatId: tripBoats.boatId,
  boatName: boats.name,
  boatImage: boats.mainImage,
  dockInfo: boats.dockInfo,
  ownerAccountId: tripBoats.ownerAccountId,
  ownerName: ownerAccounts.name,
  ownerIsHouse: ownerAccounts.isHouse,
  ownerPhone: ownerAccounts.contactPhone,
  ownerSmsConsentAt: ownerAccounts.smsConsentAt,
  startsAt: tripBoats.startsAt,
  endsAt: tripBoats.endsAt,
  guestCount: tripBoats.guestCount,
  pickupLocation: tripBoats.pickupLocation,
  ownerPayCents: tripBoats.ownerPayCents,
  captainUserId: tripBoats.captainUserId,
  removedAt: tripBoats.removedAt,
  ownerAskedAt: tripBoats.ownerAskedAt,
  ownerAnswerDueAt: tripBoats.ownerAnswerDueAt,
  ownerConfirmedAt: tripBoats.ownerConfirmedAt,
  ownerConfirmedByUserId: tripBoats.ownerConfirmedByUserId,
  ownerDeclinedAt: tripBoats.ownerDeclinedAt,
  ownerDeclineReason: tripBoats.ownerDeclineReason,
  ownerAnsweredVia: tripBoats.ownerAnsweredVia,
};

/** The rows, each with its trip's price summed from its lines (shared/money, never in SQL). */
async function select(q: Queryable, where: SQL | undefined): Promise<OwnerAskFacts[]> {
  const rows = await q
    .select(columns)
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .where(where)
    .orderBy(asc(tripBoats.startsAt), asc(tripBoats.id));
  if (rows.length === 0) return [];
  const lines = await q
    .select({ tripId: tripLines.tripId, amountCents: tripLines.amountCents })
    .from(tripLines)
    .where(inArray(tripLines.tripId, uniqueIds(rows.map((r) => r.tripId))));
  return rows.map((r) => {
    const own = lines.filter((l) => l.tripId === r.tripId);
    return { ...r, guestPriceCents: own.length > 0 ? tripTotalCents(own) : null } as OwnerAskFacts;
  });
}

/** The facts of these trip boats (removed ones too), in start order. */
export async function getOwnerAskFacts(
  q: Queryable,
  tripBoatIds: string[]
): Promise<OwnerAskFacts[]> {
  const ids = uniqueIds(tripBoatIds);
  if (ids.length === 0) return [];
  return select(q, inArray(tripBoats.id, ids));
}

export async function getOwnerAskFact(
  q: Queryable,
  tripBoatId: string
): Promise<OwnerAskFacts | null> {
  return (await getOwnerAskFacts(q, [tripBoatId]))[0] ?? null;
}

/** The boat as owners and guests know it: its public title when it has one, else its name. */
export async function getBoatTitle(q: Queryable, boatId: string): Promise<string | null> {
  const [row] = await q
    .select({ name: boats.name, displayTitle: boats.displayTitle })
    .from(boats)
    .where(eq(boats.id, boatId))
    .limit(1);
  return row ? row.displayTitle || row.name : null;
}

/** The trip's boats still on it. */
export async function getTripOwnerAskFacts(q: Queryable, tripId: string): Promise<OwnerAskFacts[]> {
  return select(q, and(eq(tripBoats.tripId, tripId), isNull(tripBoats.removedAt)));
}

/**
 * The tick's asks (PORTALS 10.1 rows 8 and 12): boats still on an open,
 * visible trip that hasn't started, asked with a deadline and not answered.
 */
export async function listOpenOwnerAsks(q: Queryable, now: Date): Promise<OwnerAskFacts[]> {
  return select(
    q,
    and(
      inArray(trips.stage, ["REQUESTED", "QUOTED", "RESERVED", "CONFIRMED"]),
      eq(trips.hiddenUntilPaid, false),
      isNull(tripBoats.removedAt),
      isNotNull(tripBoats.ownerAnswerDueAt),
      isNull(tripBoats.ownerConfirmedAt),
      isNull(tripBoats.ownerDeclinedAt),
      gt(tripBoats.startsAt, now)
    )
  );
}

/**
 * An owner's asks waiting on them (Overview > Waiting on you, Charters >
 * Requests): open and not answered, on boats that haven't started.
 */
export async function listOwnerRequests(
  q: Queryable,
  ownerAccountId: string,
  now: Date
): Promise<OwnerAskFacts[]> {
  return select(
    q,
    and(
      eq(tripBoats.ownerAccountId, ownerAccountId),
      inArray(trips.stage, ["REQUESTED", "QUOTED", "RESERVED", "CONFIRMED"]),
      eq(trips.hiddenUntilPaid, false),
      isNull(tripBoats.removedAt),
      isNotNull(tripBoats.ownerAnswerDueAt),
      isNull(tripBoats.ownerConfirmedAt),
      isNull(tripBoats.ownerDeclinedAt),
      gt(tripBoats.startsAt, now)
    )
  );
}
