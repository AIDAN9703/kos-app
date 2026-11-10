import { sql } from "drizzle-orm";
import { pgTable, text, integer, boolean, uuid, timestamp, index, check } from "drizzle-orm/pg-core";
import { cents } from "../columns";
import { users } from "@/database/schema/tables";
import { captainStatusEnum } from "@/database/schema/enums";

/**
 * Captain Profiles - Profile extension for users who are captains
 * 
 * Key design decisions:
 * - userId IS the primary key (not a separate id) - this is a profile extension pattern
 * - References users.id directly - no indirection
 * - Used for internal fleet management (admin assigns captains to bookings)
 */
export const captainProfiles = pgTable("captain_profile", {
  // Primary key IS the user ID (profile extension pattern)
  userId: uuid("user_id").notNull().primaryKey().references(() => users.id, { onDelete: "cascade" }),

  // Status for admin management
  status: captainStatusEnum("status").default("PENDING").notNull(),

  // Licensing & Compliance (REQUIRED for captains)
  uscgLicensed: boolean("uscg_licensed").default(false).notNull(),
  licenseType: text("license_type"),
  licenseNumber: text("license_number"),
  licenseExpiry: timestamp("license_expiry", { mode: "date", withTimezone: true }),

  // Professional Info
  yearsExperience: integer("years_experience"),

  // Capabilities (helps admin assign appropriately)
  maxPassengers: integer("max_passengers"),        // What size boats they can handle

  // Admin notes (internal use only)
  adminNotes: text("admin_notes"),

  // Verification tracking
  verifiedAt: timestamp("verified_at", { mode: "date", withTimezone: true }),
  verifiedByUserId: uuid("verified_by_user_id").references(() => users.id, { onDelete: "set null" }),

  // What KOS usually pays this captain for a trip (USD cents); the trip boat's captain cost starts here.
  defaultTripCostCents: cents("default_trip_cost_cents"),

  // Timestamps
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("captain_profile_status_idx").on(table.status),
  index("captain_profile_license_expiry_idx").on(table.licenseExpiry),
  check("captain_profile_trip_cost", sql`coalesce(${table.defaultTripCostCents}, 0) >= 0`),
]);
