import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { CHECKOUT_OPTIONS, PAYMENT_METHODS, PAYMENT_STATES } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { trips } from "./trips.table";
import { users } from "./users.table";

/**
 * One real payment per row, keyed by trip (the old table is legacy_payment). A PENDING
 * Stripe row is the open checkout: there is no separate checkout table.
 */
export const payments = pgTable("payment", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "restrict" }),
  amountCents: cents("amount_cents").notNull(),
  state: text("state", { enum: PAYMENT_STATES }).notNull(),
  method: text("method", { enum: PAYMENT_METHODS }),          // null until a Stripe payment settles
  checkoutOption: text("checkout_option", { enum: CHECKOUT_OPTIONS }),
  stripeCheckoutSessionId: text("stripe_checkout_session_id").unique(),
  stripeCheckoutUrl: text("stripe_checkout_url"),
  checkoutExpiresAt: ts("checkout_expires_at"),
  stripePaymentIntentId: text("stripe_payment_intent_id").unique(),
  stripeChargeId: text("stripe_charge_id"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeMethodType: text("stripe_method_type"),               // 'card' | 'us_bank_account' | 'link' | …
  stripeFeeCents: cents("stripe_fee_cents"),
  reference: text("reference"),                               // Zelle confirmation, check number, "Visa •••• 4242"
  note: text("note"),
  idempotencyKey: text("idempotency_key").unique(),           // staff form submissions
  recordedByUserId: uuid("recorded_by_user_id").references(() => users.id, { onDelete: "set null" }),
  receivedAt: ts("received_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("payment_trip_idx").on(t.tripId),
  index("payment_state_idx").on(t.state),
  index("payment_pending_idx").on(t.checkoutExpiresAt).where(sql`${t.state} = 'PENDING'`),
  check("payment_state_valid", oneOf(t.state, PAYMENT_STATES)),
  check("payment_method_valid", oneOf(t.method, PAYMENT_METHODS)),
  check("payment_checkout_option_valid", oneOf(t.checkoutOption, CHECKOUT_OPTIONS)),
  check("payment_amount_positive", sql`${t.amountCents} > 0`),
  check("payment_fee", sql`coalesce(${t.stripeFeeCents}, 0) >= 0`),
  check("payment_succeeded_facts", sql`${t.state} <> 'SUCCEEDED' OR (${t.receivedAt} IS NOT NULL AND ${t.method} IS NOT NULL)`),
  check("payment_manual_shape", sql`${t.method} IS NULL OR ${t.method} IN ('CARD','BANK_DEBIT','BNPL')
    OR (${t.state} = 'SUCCEEDED' AND ${t.stripeCheckoutSessionId} IS NULL AND ${t.stripePaymentIntentId} IS NULL)`),
]);
