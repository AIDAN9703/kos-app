import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, customers, tripBoats, trips, users } from "@/database/schema";
import { tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import type { TripStage } from "@/shared/domain/values";
import type { CaptainSheetFacts } from "../domain/captain-sheet";

/** What the captain's notices read: one trip boat with its trip, guest and captain. */

const SMS_PREFERENCES = ["ALL", "IMPORTANT_ONLY", "NONE"] as const;
type SmsPreference = (typeof SMS_PREFERENCES)[number];

async function sheetRows(q: Queryable, where: SQL | undefined): Promise<CaptainSheetFacts[]> {
  const rows = await q
    .select({
      tripId: trips.id,
      tripNumber: trips.number,
      stage: trips.stage,
      timezone: tripTimezoneSql,
      occasion: trips.occasion,
      guestNotes: trips.guestNotes,
      guestName: customers.name,
      tripBoatId: tripBoats.id,
      boatName: boats.name,
      dockInfo: boats.dockInfo,
      pickupLocation: tripBoats.pickupLocation,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      guestCount: tripBoats.guestCount,
      removedAt: tripBoats.removedAt,
      captainUserId: users.id,
      captainName: users.name,
      captainFirstName: users.firstName,
      captainLastName: users.lastName,
      captainEmail: users.email,
      captainPhone: users.phoneNumber,
      captainSms: users.smsNotifications,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .leftJoin(users, eq(users.id, tripBoats.captainUserId))
    .where(where)
    .orderBy(asc(tripBoats.startsAt), asc(tripBoats.id));
  return rows.map((r) => ({
    tripId: r.tripId,
    tripNumber: r.tripNumber,
    stage: r.stage as TripStage,
    timezone: r.timezone,
    occasion: r.occasion,
    guestNotes: r.guestNotes,
    guestName: r.guestName,
    tripBoatId: r.tripBoatId,
    boatName: r.boatName,
    dockInfo: r.dockInfo,
    pickupLocation: r.pickupLocation,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    guestCount: r.guestCount,
    removedAt: r.removedAt,
    captain:
      r.captainUserId === null || r.captainEmail === null
        ? null
        : {
            userId: r.captainUserId,
            name:
              r.captainName?.trim() ||
              [r.captainFirstName, r.captainLastName].filter(Boolean).join(" ").trim() ||
              r.captainEmail,
            email: r.captainEmail,
            phone: r.captainPhone,
            smsNotifications: SMS_PREFERENCES.includes(r.captainSms as SmsPreference)
              ? (r.captainSms as SmsPreference)
              : null,
          },
  }));
}

/** One trip boat, as its captain's notice reads it; null when there's no such boat. */
export async function getCaptainSheet(
  q: Queryable,
  tripBoatId: string
): Promise<CaptainSheetFacts | null> {
  const [row] = await sheetRows(q, eq(tripBoats.id, tripBoatId));
  return row ?? null;
}

/**
 * Captained boats still on booked trips (Reserved, Confirmed) that start in
 * [from, to): the day-before notice's candidates. A hidden Instant Book trip
 * is never Reserved, so it can't be among them.
 */
export async function listBookedCaptainedBoatsStarting(
  q: Queryable,
  from: Date,
  to: Date
): Promise<CaptainSheetFacts[]> {
  return sheetRows(
    q,
    and(
      isNotNull(tripBoats.captainUserId),
      isNull(tripBoats.removedAt),
      inArray(trips.stage, ["RESERVED", "CONFIRMED"]),
      gte(tripBoats.startsAt, from),
      lt(tripBoats.startsAt, to)
    )
  );
}
