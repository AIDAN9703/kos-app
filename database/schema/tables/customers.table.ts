import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, pk, ts, updatedAt } from "../columns";
import { brokers } from "./brokers.table";
import { users } from "./users.table";

/**
 * Everyone KOS deals with, with or without an account. The mailing list is folded in: marketing
 * email is on for everyone with an email here, but the ones whyNotMailed leaves out
 * (features/marketing/domain/mailable.ts, rule 14.2).
 */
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
  // Where KOS first got them; it never changes, and it's the list they're on in Resend:
  // 'account' | 'booking' | 'inquiry' | 'staff' | 'website:<form>', or, for an address that came in for the
  // mailing list, 'import:<list>' | 'news' (the news page) | 'added' (Add contacts, one person)
  source: text("source").notNull(),
  stripeCustomerId: text("stripe_customer_id").unique(),
  // Their last yes to marketing email, if there is one on record. Nobody needs one: it only counts against an
  // older unsubscribe, and for someone who works with KOS. How: 'profile settings' (the person's own act, signed in,
  // the only one that counts in either case) | 'news form' (anyone can type an address there, so it's only a note of
  // when and how); older ones: 'legacy:<list>' | 'booking_form' | 'import:…' | …
  marketingConsentAt: ts("marketing_consent_at"),
  marketingConsentSource: text("marketing_consent_source"),
  marketingUnsubscribedAt: ts("marketing_unsubscribed_at"),   // no marketing email from here on, until a newer yes of their own
  smsConsentAt: ts("sms_consent_at"),
  smsConsentSource: text("sms_consent_source"),
  smsOptedOutAt: ts("sms_opted_out_at"),                      // STOP
  // Their yes to offers by text, its own box and never part of the trip texts': when, on which form, and the number
  // it was for (E.164). It counts only while that's still their number; a STOP clears it.
  marketingSmsConsentAt: ts("marketing_sms_consent_at"),
  marketingSmsConsentSource: text("marketing_sms_consent_source"),
  marketingSmsConsentPhone: text("marketing_sms_consent_phone"),
  resendContactId: text("resend_contact_id"),                 // their contact in Resend; null = none, or taken off its lists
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
  check(
    "customer_marketing_sms_consent_set",
    sql`num_nonnulls(${t.marketingSmsConsentAt}, ${t.marketingSmsConsentSource}, ${t.marketingSmsConsentPhone}) IN (0, 3)`
  ),
]);
