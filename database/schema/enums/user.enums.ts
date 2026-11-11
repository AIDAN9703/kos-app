import { pgEnum } from "drizzle-orm/pg-core";

// Roles live in user.role as text (shared/lib/auth/permissions.ts); a login is
// switched off by Better Auth's `banned`.

// Captain profile status
export const captainStatusEnum = pgEnum("CaptainStatus", [
  "PENDING",           // Awaiting verification
  "ACTIVE",            // Verified and available for assignment
  "INACTIVE",          // Temporarily unavailable
  "ON_LEAVE",          // Extended absence
  "SUSPENDED",         // Admin suspended
]);

// Crew profile status (same lifecycle as captains; separate enum for DB clarity)
export const crewStatusEnum = pgEnum("CrewStatus", [
  "PENDING",
  "ACTIVE",
  "INACTIVE",
  "ON_LEAVE",
  "SUSPENDED",
]);
