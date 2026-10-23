import "server-only";

import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/database/client";
import {
  boats,
  captainProfiles,
  regions,
  sessions,
  tripBoatCrew,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import type { AccountUser, CaptainAssignment, CaptainSummary } from "./profile.types";

/**
 * Queries for the profile section, each scoped to one user's id: the
 * account, its sessions, and (for captains) the trips they're on. Not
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
  username: users.username,
  bio: users.bio,
  address: users.address,
  city: users.city,
  state: users.state,
  postalCode: users.postalCode,
  country: users.country,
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

// ── Captain ────────────────────────────────────────────────────────────────

/** The trip boats this person is on: as the captain, or in the crew. Dropped boats don't count. */
function assignedTo(userId: string) {
  const crewOf = db
    .select({ id: tripBoatCrew.tripBoatId })
    .from(tripBoatCrew)
    .where(eq(tripBoatCrew.userId, userId));
  return and(
    isNull(tripBoats.removedAt),
    or(eq(tripBoats.captainUserId, userId), inArray(tripBoats.id, crewOf))
  );
}

export async function getCaptainSummary(userId: string): Promise<CaptainSummary | null> {
  const [profile] = await db
    .select({
      status: captainProfiles.status,
      uscgLicensed: captainProfiles.uscgLicensed,
      licenseType: captainProfiles.licenseType,
      licenseExpiry: captainProfiles.licenseExpiry,
      totalTripsCompleted: captainProfiles.totalTripsCompleted,
      yearsExperience: captainProfiles.yearsExperience,
    })
    .from(captainProfiles)
    .where(eq(captainProfiles.userId, userId))
    .limit(1);
  if (!profile) return null;

  const upcoming = await db
    .select({
      id: tripBoats.id,
      boatName: boats.name,
      boatImage: boats.mainImage,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      timezone: regions.timezone,
      guests: tripBoats.guestCount,
      pickupLocation: tripBoats.pickupLocation,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .where(
      and(
        assignedTo(userId),
        inArray(trips.stage, ["RESERVED", "CONFIRMED"]),
        gte(tripBoats.startsAt, new Date())
      )
    )
    .orderBy(asc(tripBoats.startsAt))
    .limit(10);
  const [completed] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(and(assignedTo(userId), eq(trips.stage, "COMPLETED")));

  const assignments: CaptainAssignment[] = upcoming.map((row) => ({
    ...row,
    boatName: row.boatName || "Charter",
  }));
  return { profile, upcoming: assignments, completedCount: completed?.count ?? 0 };
}
