import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { BOOKED_VIA, BOOKING_SOURCES, CANCEL_REASONS, LOST_REASONS, TRIP_STAGES } from "@/shared/domain/values";
import { createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { customers } from "./customers.table";
import { inquiries } from "./inquiries.table";
import { offers } from "./offers.table";
import { regions } from "./regions.table";
import { users } from "./users.table";

/** The core record: one outing for one customer, on one or more boats (trip_boat). */
export const trips = pgTable("trip", {
  id: pk(),
  number: integer("number").notNull().unique().generatedByDefaultAsIdentity({ startWith: 1001 }),  // shown as KOS-1042
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
  stage: text("stage", { enum: TRIP_STAGES }).notNull().default("REQUESTED"),
  bookedVia: text("booked_via", { enum: BOOKED_VIA }).notNull(),
  source: text("source", { enum: BOOKING_SOURCES }).notNull(),
  inquiryId: uuid("inquiry_id").references(() => inquiries.id, { onDelete: "set null" }).unique(),
  offerId: uuid("offer_id").references(() => offers.id, { onDelete: "restrict" }),   // the code on it: set before there is a price, and what counts as a use
  regionId: text("region_id").references(() => regions.id, { onDelete: "restrict" }),   // set by the app for every new trip (7.2)
  staffUserId: uuid("staff_user_id").references(() => users.id, { onDelete: "set null" }),        // assigned to: an admin, or the guest's own broker
  serviceFeeBps: integer("service_fee_bps").notNull(),       // snapshots: each trip keeps the numbers it was priced with
  depositBps: integer("deposit_bps").notNull(),
  balanceDueDays: integer("balance_due_days").notNull(),
  balanceDueOn: date("balance_due_on", { mode: "string" }),   // a staff override (region-local date)
  payLaterReason: text("pay_later_reason"),
  payLaterSetByUserId: uuid("pay_later_set_by_user_id").references(() => users.id, { onDelete: "set null" }),
  payLaterSetAt: ts("pay_later_set_at"),
  hiddenUntilPaid: boolean("hidden_until_paid").notNull().default(false),   // Instant Book in checkout
  occasion: text("occasion"),
  guestNotes: text("guest_notes"),
  staffNotes: text("staff_notes"),
  noShow: boolean("no_show").notNull().default(false),
  bookedAt: ts("booked_at"),   // when it last became Reserved from a request or a quote (the sale); cleared on reopen
  confirmedAt: ts("confirmed_at"),
  confirmedByUserId: uuid("confirmed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  completedAt: ts("completed_at"),
  closedAt: ts("closed_at"),
  closedByUserId: uuid("closed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  lostReason: text("lost_reason", { enum: LOST_REASONS }),
  cancelReason: text("cancel_reason", { enum: CANCEL_REASONS }),
  closeNote: text("close_note"),
  // The guest's "I agree to the Terms" when they first commit (a request, Instant Book, a first payment): proof for a chargeback
  termsAcceptedAt: ts("terms_accepted_at"),
  termsVersion: text("terms_version"),   // TERMS_VERSION then: the terms page's effective date
  termsAcceptedByUserId: uuid("terms_accepted_by_user_id").references(() => users.id, { onDelete: "set null" }),
  termsAcceptedIp: text("terms_accepted_ip"),
  termsAcceptedUserAgent: text("terms_accepted_user_agent"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  // Not null: trip_figures is behind this trip. lockTrip stamps it (whatever follows may change the
  // money) and the default stamps a new trip; refreshTripFigures clears it under the trip lock. A
  // writer that changes a money input without lockTrip must set it in the same statement or script.
  figuresStaleAt: ts("figures_stale_at").defaultNow(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("trip_stage_idx").on(t.stage),
  index("trip_customer_idx").on(t.customerId),
  index("trip_staff_idx").on(t.staffUserId),
  index("trip_region_idx").on(t.regionId),
  index("trip_created_idx").on(t.createdAt),
  index("trip_booked_idx").on(t.bookedAt),
  index("trip_offer_idx").on(t.offerId).where(sql`${t.offerId} IS NOT NULL`),
  index("trip_hidden_idx").on(t.createdAt).where(sql`${t.hiddenUntilPaid}`),
  index("trip_figures_stale_idx").on(t.figuresStaleAt).where(sql`${t.figuresStaleAt} IS NOT NULL`),
  check("trip_stage_valid", oneOf(t.stage, TRIP_STAGES)),
  check("trip_booked_via_valid", oneOf(t.bookedVia, BOOKED_VIA)),
  check("trip_source_valid", oneOf(t.source, BOOKING_SOURCES)),
  check("trip_lost_reason_valid", oneOf(t.lostReason, LOST_REASONS)),
  check("trip_cancel_reason_valid", oneOf(t.cancelReason, CANCEL_REASONS)),
  check("trip_lost_reason", sql`(${t.stage} = 'LOST') = (${t.lostReason} IS NOT NULL)`),
  check("trip_cancel_reason", sql`(${t.stage} = 'CANCELLED') = (${t.cancelReason} IS NOT NULL)`),
  check("trip_closed_at", sql`(${t.stage} IN ('LOST','CANCELLED')) = (${t.closedAt} IS NOT NULL)`),
  check("trip_completed_at", sql`(${t.stage} = 'COMPLETED') = (${t.completedAt} IS NOT NULL)`),
  check("trip_booked_at", sql`${t.stage} NOT IN ('RESERVED','CONFIRMED','COMPLETED') OR ${t.bookedAt} IS NOT NULL`),
  check("trip_not_booked_yet", sql`${t.stage} NOT IN ('REQUESTED','QUOTED') OR ${t.bookedAt} IS NULL`),
  check("trip_confirmed_at", sql`${t.stage} <> 'CONFIRMED' OR ${t.confirmedAt} IS NOT NULL`),
  check("trip_no_show", sql`NOT ${t.noShow} OR ${t.stage} = 'COMPLETED'`),
  check("trip_hidden_instant_book", sql`NOT ${t.hiddenUntilPaid} OR (${t.bookedVia} = 'INSTANT_BOOK' AND ${t.stage} = 'QUOTED')`),
  check("trip_terms_pair", sql`(${t.termsAcceptedAt} IS NULL) = (${t.termsVersion} IS NULL)`),
  check("trip_pay_later_pair", sql`(${t.payLaterReason} IS NULL) = (${t.payLaterSetAt} IS NULL)`),
  check("trip_policy_ranges", sql`${t.serviceFeeBps} BETWEEN 0 AND 2000 AND ${t.depositBps} BETWEEN 0 AND 10000
    AND ${t.balanceDueDays} BETWEEN 0 AND 365`),
]);
