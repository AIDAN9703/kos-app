import { pgTable, text, boolean, uuid, timestamp, index } from "drizzle-orm/pg-core";
import { userStatusEnum } from "@/database/schema/enums";



export const users = pgTable(
  "user",
  {
    // Core Identity
    id: uuid("id").defaultRandom().notNull().primaryKey(),
    email: text("email").notNull().unique(),
    status: userStatusEnum("status").default("ACTIVE").notNull(),

    // Access: comma-separated roles (superadmin, admin, broker, captain, crew, customer).
    // Owners aren't a role: they're members of an owner account. See
    // shared/lib/auth/permissions.ts.
    role: text("role").default("customer").notNull(),
    banned: boolean("banned").default(false),
    banReason: text("ban_reason"),
    banExpires: timestamp("ban_expires", { mode: "date", withTimezone: true }),

    // Personal Information
    // Display name (first + last). Better Auth requires it; kept in step with
    // firstName/lastName wherever those change.
    name: text("name").default("").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    phoneNumber: text("phone_number"),
    bio: text("bio"),

    // Profile Media
    profileImage: text("profile_image"),

    // Verification (sign-in methods live in the `account` table)
    emailVerified: boolean("email_verified").default(false).notNull(),
    phoneVerified: boolean("phone_verified").default(false).notNull(),
    // Its first sign-in, any way in: written once by shared/lib/auth/auth.ts and never
    // undone (features/users/sign-in-state.ts). Not one of Better Auth's user fields.
    firstSignedInAt: timestamp("first_signed_in_at", { mode: "date", withTimezone: true }),

    // Home city (the profile checklist asks for it)
    city: text("city"),

    // Terms & Agreements
    termsAcceptedAt: timestamp("terms_accepted_at", { mode: "date", withTimezone: true }),
    privacyPolicyAcceptedAt: timestamp("privacy_policy_accepted_at", { mode: "date", withTimezone: true }),


    // Timestamps
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("status_idx").on(table.status)]
);