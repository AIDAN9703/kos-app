import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, smallint, text, unique, uuid } from "drizzle-orm/pg-core";
import { OWNER_ANSWER_VIAS, OWNER_DECLINE_REASONS } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { boats } from "./boats.table";
import { ownerAccounts } from "./ownerAccounts.table";
import { trips } from "./trips.table";
import { users } from "./users.table";

/** One boat on a trip. Migrated rows keep the old booking ids. */
export const tripBoats = pgTable("trip_boat", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  boatId: uuid("boat_id").notNull().references(() => boats.id, { onDelete: "restrict" }),
  ownerAccountId: uuid("owner_account_id").notNull().references(() => ownerAccounts.id, { onDelete: "restrict" }),  // owner at the time (11.8)
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  guestCount: integer("guest_count").notNull(),
  pickupLocation: text("pickup_location"),
  ownerPayCents: cents("owner_pay_cents"),                    // null = not set; the app never sets it on a house boat, and a house boat's counts as 0
  ownerPaySetAt: ts("owner_pay_set_at"),                      // last decision on owner pay; gates payouts (phase 0 semantics)
  ownerPaySetByUserId: uuid("owner_pay_set_by_user_id").references(() => users.id, { onDelete: "set null" }),
  ownerPayReleasedAt: ts("owner_pay_released_at"),            // a super admin released it (B37); stands while owner_pay_set_at isn't later
  ownerPayReleasedByUserId: uuid("owner_pay_released_by_user_id").references(() => users.id, { onDelete: "set null" }),
  captainUserId: uuid("captain_user_id").references(() => users.id, { onDelete: "set null" }),
  captainCostCents: cents("captain_cost_cents"),
  ownerConfirmedAt: ts("owner_confirmed_at"),
  ownerConfirmedByUserId: uuid("owner_confirmed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  ownerConfirmationNote: text("owner_confirmation_note"),    // optional since 0091: owner_answered_via says how
  ownerAskedAt: ts("owner_asked_at"),                         // the latest ask; seeds the answer link (PORTALS 12.1)
  ownerAnswerDueAt: ts("owner_answer_due_at"),                // the deadline (7.4)
  ownerDeclinedAt: ts("owner_declined_at"),                   // a no, for staff to act on
  ownerDeclineReason: text("owner_decline_reason").$type<(typeof OWNER_DECLINE_REASONS)[number]>(),
  ownerAnsweredVia: text("owner_answered_via").$type<(typeof OWNER_ANSWER_VIAS)[number]>(), // set exactly when there's a yes or a no
  removedAt: ts("removed_at"),                                // dropped from the trip (rule 7.5)
  removedByUserId: uuid("removed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  removedReason: text("removed_reason"),
  sortOrder: smallint("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique("trip_boat_id_boat_unique").on(t.id, t.boatId),     // target of busy_time's composite FK
  unique("trip_boat_id_trip_unique").on(t.id, t.tripId),     // target of trip_line / trip_cost composite FKs
  index("trip_boat_trip_idx").on(t.tripId),
  index("trip_boat_boat_starts_idx").on(t.boatId, t.startsAt),
  index("trip_boat_captain_starts_idx").on(t.captainUserId, t.startsAt),
  index("trip_boat_owner_idx").on(t.ownerAccountId),
  check("trip_boat_range", sql`${t.endsAt} > ${t.startsAt}`),
  check("trip_boat_guests", sql`${t.guestCount} > 0`),
  check("trip_boat_money", sql`coalesce(${t.ownerPayCents}, 0) >= 0 AND coalesce(${t.captainCostCents}, 0) >= 0`),
  check("trip_boat_owner_pay_set", sql`${t.ownerPayCents} IS NULL OR ${t.ownerPaySetAt} IS NOT NULL`),
  check("trip_boat_removed_pair", sql`(${t.removedAt} IS NULL) = (${t.removedReason} IS NULL)`),
  // The owner's answer (0091, PORTALS 12.1).
  check("trip_boat_answer_due", sql`${t.ownerAnswerDueAt} > ${t.ownerAskedAt}`),
  check("trip_boat_yes_or_no", sql`${t.ownerConfirmedAt} IS NULL OR ${t.ownerDeclinedAt} IS NULL`),
  check("trip_boat_decline_reason_valid", oneOf(t.ownerDeclineReason, OWNER_DECLINE_REASONS)),
  check("trip_boat_decline_pair", sql`(${t.ownerDeclinedAt} IS NULL) = (${t.ownerDeclineReason} IS NULL)`),
  check("trip_boat_answered_via_valid", oneOf(t.ownerAnsweredVia, OWNER_ANSWER_VIAS)),
  check("trip_boat_answered_via_set", sql`(${t.ownerAnsweredVia} IS NULL) = (${t.ownerConfirmedAt} IS NULL AND ${t.ownerDeclinedAt} IS NULL)`),
  check("trip_boat_auto_is_yes", sql`${t.ownerAnsweredVia} <> 'AUTO' OR ${t.ownerConfirmedAt} IS NOT NULL`),
]);
