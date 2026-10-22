import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { MESSAGE_CHANNELS, MESSAGE_STATUSES } from "@/shared/domain/values";
import { createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { customers } from "./customers.table";
import { inquiries } from "./inquiries.table";
import { ownerAccounts } from "./ownerAccounts.table";
import { trips } from "./trips.table";

/** Every email and text, keyed so nothing sends twice (rule 14.4). */
export const messages = pgTable("message", {
  id: pk(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  channel: text("channel", { enum: MESSAGE_CHANNELS }).notNull(),
  template: text("template").notNull(),
  toAddress: text("to_address").notNull(),
  subject: text("subject"),
  data: jsonb("data").notNull(),                              // the template data, so a retry can re-render
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  tripId: uuid("trip_id").references(() => trips.id, { onDelete: "set null" }),
  inquiryId: uuid("inquiry_id").references(() => inquiries.id, { onDelete: "set null" }),
  ownerAccountId: uuid("owner_account_id").references(() => ownerAccounts.id, { onDelete: "set null" }),
  status: text("status", { enum: MESSAGE_STATUSES }).notNull().default("SENDING"),
  attempts: integer("attempts").notNull().default(1),
  providerMessageId: text("provider_message_id"),
  error: text("error"),
  skippedReason: text("skipped_reason"),                      // 'no_sms_consent' | 'sms_opted_out' | 'no_recipient' | …
  redirectedTo: text("redirected_to"),                        // outside production
  sentAt: ts("sent_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("message_trip_idx").on(t.tripId, t.createdAt),
  index("message_inquiry_idx").on(t.inquiryId, t.createdAt),
  index("message_retry_idx").on(t.status, t.updatedAt).where(sql`${t.status} IN ('FAILED','SENDING')`),
  check("message_channel_valid", oneOf(t.channel, MESSAGE_CHANNELS)),
  check("message_status_valid", oneOf(t.status, MESSAGE_STATUSES)),
]);
