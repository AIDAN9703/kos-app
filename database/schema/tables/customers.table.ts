import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, pk, ts, updatedAt } from "../columns";
import { brokers } from "./brokers.table";
import { users } from "./users.table";

/** Everyone KOS deals with, with or without an account. The marketing list is folded in. */
export const customers = pgTable("customer", {
  id: pk(),
  name: text("name").notNull(),
  email: text("email").unique(),                              // lowercased; never a marketplace relay
  phone: text("phone"),                                       // E.164 when known
  relayEmail: text("relay_email"),                            // a marketplace relay address; never matched on
  socialHandle: text("social_handle"),
  company: text("company"),
  notes: text("notes"),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }).unique(),
  brokerId: uuid("broker_id").references(() => brokers.id, { onDelete: "restrict" }),  // the outside broker whose client this is; null = KOS's own guest
  source: text("source").notNull(),                           // 'account' | 'booking' | 'inquiry' | 'staff' | 'import:<list>'
  stripeCustomerId: text("stripe_customer_id").unique(),
  marketingConsentAt: ts("marketing_consent_at"),
  marketingConsentSource: text("marketing_consent_source"),   // how: 'booking_form' | 'legacy:<list>' | 'staff:<user id>' | …
  marketingUnsubscribedAt: ts("marketing_unsubscribed_at"),
  smsConsentAt: ts("sms_consent_at"),
  smsConsentSource: text("sms_consent_source"),
  smsOptedOutAt: ts("sms_opted_out_at"),                      // STOP
  resendContactId: text("resend_contact_id"),
  resendSyncedAt: ts("resend_synced_at"),                     // null = a change waits to go to Resend
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("customer_phone_idx").on(t.phone),
  index("customer_name_idx").on(t.name),
  index("customer_broker_idx").on(t.brokerId).where(sql`${t.brokerId} IS NOT NULL`),
  index("customer_resend_pending_idx").on(t.updatedAt).where(sql`${t.resendSyncedAt} IS NULL`),
  check("customer_email_normalized", sql`${t.email} IS NULL OR ${t.email} = lower(btrim(${t.email}))`),
  check("customer_marketing_consent_pair", sql`(${t.marketingConsentAt} IS NULL) = (${t.marketingConsentSource} IS NULL)`),
  check("customer_sms_consent_pair", sql`(${t.smsConsentAt} IS NULL) = (${t.smsConsentSource} IS NULL)`),
]);
