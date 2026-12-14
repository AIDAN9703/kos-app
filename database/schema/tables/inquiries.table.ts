import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { preferredTimeOfDayEnum } from "@/database/schema/enums";
import { BOOKING_SOURCES, INQUIRY_CLOSE_REASONS, INQUIRY_STATUSES, WEBSITE_FORMS } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { boats } from "./boats.table";
import { customers } from "./customers.table";
import { regions } from "./regions.table";
import { users } from "./users.table";

/** A question, not a booking. Converting one makes a trip. */
export const inquiries = pgTable("inquiry", {
  id: pk(),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
  source: text("source", { enum: BOOKING_SOURCES }).notNull(),
  websiteForm: text("website_form", { enum: WEBSITE_FORMS }),
  status: text("status", { enum: INQUIRY_STATUSES }).notNull().default("NEW"),
  message: text("message"),
  regionId: text("region_id").references(() => regions.id, { onDelete: "restrict" }),
  boatId: uuid("boat_id").references(() => boats.id, { onDelete: "set null" }),
  preferredDate: date("preferred_date", { mode: "string" }),
  dateFlexible: boolean("date_flexible").notNull().default(false),
  preferredTimeOfDay: preferredTimeOfDayEnum("preferred_time_of_day"),
  durationHours: integer("duration_hours"),
  durationDays: integer("duration_days"),
  guestCount: integer("guest_count"),
  occasion: text("occasion"),
  destination: text("destination"),
  budgetCents: cents("budget_cents"),
  staffUserId: uuid("staff_user_id").references(() => users.id, { onDelete: "set null" }),
  firstRepliedAt: ts("first_replied_at"),
  closedAt: ts("closed_at"),
  closedByUserId: uuid("closed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  closeReason: text("close_reason", { enum: INQUIRY_CLOSE_REASONS }),
  closeNote: text("close_note"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("inquiry_status_created_idx").on(t.status, t.createdAt),
  index("inquiry_staff_idx").on(t.staffUserId),
  index("inquiry_customer_idx").on(t.customerId),
  check("inquiry_source_valid", oneOf(t.source, BOOKING_SOURCES)),
  check("inquiry_website_form_valid", oneOf(t.websiteForm, WEBSITE_FORMS)),
  check("inquiry_status_valid", oneOf(t.status, INQUIRY_STATUSES)),
  check("inquiry_close_reason_valid", oneOf(t.closeReason, INQUIRY_CLOSE_REASONS)),
  check("inquiry_closed", sql`(${t.status} = 'CLOSED') = (${t.closeReason} IS NOT NULL AND ${t.closedAt} IS NOT NULL)`),
  check("inquiry_numbers", sql`coalesce(${t.guestCount}, 1) > 0 AND coalesce(${t.durationHours}, 1) > 0
    AND coalesce(${t.durationDays}, 1) > 0 AND coalesce(${t.budgetCents}, 0) >= 0`),
]);
