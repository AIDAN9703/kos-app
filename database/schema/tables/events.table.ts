import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { contactMethodEnum } from "@/database/schema/enums";
import { ACTOR_KINDS } from "@/shared/domain/values";
import { createdAt, oneOf, pk } from "../columns";
import { boats } from "./boats.table";
import { customers } from "./customers.table";
import { inquiries } from "./inquiries.table";
import { ownerAccounts } from "./ownerAccounts.table";
import { tripBoats } from "./tripBoats.table";
import { trips } from "./trips.table";
import { users } from "./users.table";

/** One append-only history (merges booking_event and booking_status_history). */
export const events = pgTable("event", {
  id: pk(),
  tripId: uuid("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  tripBoatId: uuid("trip_boat_id").references(() => tripBoats.id, { onDelete: "set null" }),
  inquiryId: uuid("inquiry_id").references(() => inquiries.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "cascade" }),
  ownerAccountId: uuid("owner_account_id").references(() => ownerAccounts.id, { onDelete: "cascade" }),
  boatId: uuid("boat_id").references(() => boats.id, { onDelete: "cascade" }),
  subjectUserId: uuid("subject_user_id").references(() => users.id, { onDelete: "cascade" }),  // role and settings changes
  type: text("type").notNull(),                               // EVENT_TYPES; migrated 'booking.*' and 'legacy.status_changed'
  actorKind: text("actor_kind", { enum: ACTOR_KINDS }).notNull(),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  channel: text("channel"),
  summary: text("summary").notNull(),                         // the timeline line
  content: text("content"),                                   // a note body or contact summary
  contactMethod: contactMethodEnum("contact_method"),
  before: jsonb("before"),
  after: jsonb("after"),
  data: jsonb("data"),                                        // ids (payment_id, refund_id, payout_id …), amounts, metadata
  createdAt: createdAt(),
}, (t) => [
  index("event_trip_idx").on(t.tripId, t.createdAt),
  index("event_inquiry_idx").on(t.inquiryId, t.createdAt),
  index("event_customer_idx").on(t.customerId, t.createdAt),
  index("event_owner_idx").on(t.ownerAccountId, t.createdAt),
  index("event_boat_idx").on(t.boatId, t.createdAt),
  index("event_type_idx").on(t.type),
  index("event_created_idx").on(t.createdAt),
  check("event_actor_kind_valid", oneOf(t.actorKind, ACTOR_KINDS)),
  check("event_has_subject", sql`num_nonnulls(${t.tripId}, ${t.inquiryId}, ${t.customerId}, ${t.ownerAccountId},
    ${t.boatId}, ${t.subjectUserId}) >= 1`),
]);
