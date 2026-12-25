import "server-only";

import { and, asc, eq, gte, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/database/client";
import {
  boats,
  captainProfiles,
  sessions,
  tripBoatCrew,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import { tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import type { AccountUser, CaptainAssignment, CaptainSummary } from "./profile.types";

/**
 * Queries for the profile section, each scoped to one user's id: the
 * account, its sessions, and (for captains and crew) the trips they're on. Not
 * access-checked: pages and actions go through profile.data.ts, which passes
 * the signed-in person's own id (never one from the URL). Trips and
 * consent are read through the trips and customers modules.
 */

// ── Account ────────────────────────────────────────────────────────────────

const accountColumns = {
  id: users.id,
  firstName: users.firstName,
  lastName: users.lastName,
  email: users.email,
  emailVerified: users.emailVerified,
  phoneNumber: users.phoneNumber,
  phoneVerified: users.phoneVerified,
  profileImage: users.profileImage,
  bio: users.bio,
  city: users.city,
  createdAt: users.createdAt,
} satisfies { [K in keyof AccountUser]: unknown };

export async function getAccount(userId: string): Promise<AccountUser | null> {
  const [row] = await db.select(accountColumns).from(users).where(eq(users.id, userId)).limit(1);
  return row ?? null;
}

/** Devices the person is signed in on: sessions that haven't expired. */
export async function countActiveSessions(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gte(sessions.expiresAt, new Date())));
  return row?.n ?? 0;
}

/** Write the person's own editable columns (the data layer decides which). */
export async function updateAccount(
  userId: string,
  patch: Partial<typeof users.$inferInsert>
): Promise<void> {
  await db
    .update(users)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(users.id, userId));
}

// ── Captain and crew ───────────────────────────────────────────────────────

/** The trip boats this person is on: as the captain, or in the crew. Dropped boats don't count. */
function assignedTo(userId: string) {
  return and(
    isNull(tripBoats.removedAt),
    or(eq(tripBoats.captainUserId, userId), inArray(tripBoats.id, crewOf(userId)))
  );
}

/** The trip boats this person is crew on. Dropped boats don't count. */
function crewOn(userId: string) {
  return and(isNull(tripBoats.removedAt), inArray(tripBoats.id, crewOf(userId)));
}

function crewOf(userId: string) {
  return db
    .select({ id: tripBoatCrew.tripBoatId })
    .from(tripBoatCrew)
    .where(eq(tripBoatCrew.userId, userId));
}

/**
 * Booked trips (Reserved or Confirmed) on the boats `on` picks that haven't
 * started, soonest first, at most 10: the captain dashboard's and the crew
 * page's list. The times are on the trip's clock, as the guest and staff read
 * them, whatever region the boat is in now.
 */
async function upcomingOn(on: SQL | undefined): Promise<CaptainAssignment[]> {
  const rows = await db
    .select({
      id: tripBoats.id,
      boatName: boats.name,
      boatImage: boats.mainImage,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      timezone: tripTimezoneSql,
      guests: tripBoats.guestCount,
      pickupLocation: tripBoats.pickupLocation,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(
      and(on, inArray(trips.stage, ["RESERVED", "CONFIRMED"]), gte(tripBoats.startsAt, new Date()))
    )
    .orderBy(asc(tripBoats.startsAt))
    .limit(10);
  return rows.map((row) => ({ ...row, boatName: row.boatName || "Charter" }));
}

/** The booked trips this person is on as the captain or crew, from now (the captain dashboard). */
function getUpcomingAssignments(userId: string): Promise<CaptainAssignment[]> {
  return upcomingOn(assignedTo(userId));
}

/** The booked trips this person is on as crew, from now (the crew page). */
export function getCrewTrips(userId: string): Promise<CaptainAssignment[]> {
  return upcomingOn(crewOn(userId));
}

export async function getCaptainSummary(userId: string): Promise<CaptainSummary | null> {
  const [profile] = await db
    .select({
      status: captainProfiles.status,
      uscgLicensed: captainProfiles.uscgLicensed,
      licenseType: captainProfiles.licenseType,
      licenseExpiry: captainProfiles.licenseExpiry,
      yearsExperience: captainProfiles.yearsExperience,
    })
    .from(captainProfiles)
    .where(eq(captainProfiles.userId, userId))
    .limit(1);
  if (!profile) return null;

  const upcoming = await getUpcomingAssignments(userId);
  const [completed] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(and(assignedTo(userId), eq(trips.stage, "COMPLETED")));

  return { profile, upcoming, completedCount: completed?.count ?? 0 };
}
