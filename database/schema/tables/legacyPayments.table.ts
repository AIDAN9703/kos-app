import { pgTable, uuid, text, bigint, timestamp, index, unique, foreignKey } from "drizzle-orm/pg-core";
import {
  paymentStatusEnum,
  paymentTypeEnum,
  paymentMethodTypeEnum,
  payableTypeEnum
} from "@/database/schema/enums";

/**
 * The old payments table, renamed `legacy_payment` by 0084 so the new `payment`
 * (payments.table.ts) can take its name. 0087 copies it into payment, refund and
 * dispute, and 0088 drops it. Every index and constraint name carries the legacy_
 * prefix (SCHEMA §7.1).
 *
 * Polymorphic: a payment is attached to any payable entity (payable_type +
 * payable_id). One booking can have many payments (deposit, remainder, refunds).
 * Money in is a SUCCEEDED row of any type but REFUND; a SUCCEEDED REFUND row
 * is money given back. Net paid = money in − refunds (see netPaidCentsSql).
 *
 * NOTE: All monetary values are stored in CENTS (integer) for precision.
 * $10.50 = 1050 cents. Matches Stripe's API format.
 */
export const legacyPayments = pgTable("legacy_payment", {
  id: uuid("id").defaultRandom().notNull().primaryKey(),

  // Polymorphic relationship - what this payment is for
  payableType: payableTypeEnum("payable_type").notNull(),
  payableId: uuid("payable_id").notNull(),

  // Payment details (amount in cents)
  paymentType: paymentTypeEnum("payment_type").notNull(),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
  currency: text("currency").default("USD").notNull(),
  status: paymentStatusEnum("status").default("PENDING").notNull(),

  // How the payment was collected
  paymentMethodType: paymentMethodTypeEnum("payment_method_type").notNull(),
  paymentMethodDetail: text("payment_method_detail"), // card, bank_transfer, cash, check, etc.

  // Stripe integration
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  stripeCheckoutSessionId: text("stripe_checkout_session_id"),
  stripePaymentLinkId: text("stripe_payment_link_id"),
  stripeCustomerId: text("stripe_customer_id"),

  // Refund rows (paymentType REFUND): the Stripe refund (re_…) and the charge
  // row it gives money back on. One Stripe refund on a charter-party payment
  // is split across the boats' rows, so the pair is unique, not the refund id.
  stripeRefundId: text("stripe_refund_id"),
  refundedPaymentId: uuid("refunded_payment_id"),

  // Admin notes for manual payments
  notes: text("notes"),

  // Timestamps
  processedAt: timestamp("processed_at", { mode: "date", withTimezone: true }),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  // Named as 0084 renamed it: drizzle would derive …_legacy_payment_id_fk.
  foreignKey({
    name: "legacy_payment_refunded_payment_id_payment_id_fk",
    columns: [table.refundedPaymentId],
    foreignColumns: [table.id],
  }).onDelete("set null"),
  // Index for looking up payments by payable
  index("legacy_payment_payable_idx").on(table.payableType, table.payableId),
  // Index for status filtering
  index("legacy_payment_status_idx").on(table.status),
  // Index for Stripe lookups
  index("legacy_payment_stripe_intent_idx").on(table.stripePaymentIntentId),
  index("legacy_payment_stripe_session_idx").on(table.stripeCheckoutSessionId),
  unique("legacy_payment_stripe_refund_unique").on(table.stripeRefundId, table.refundedPaymentId),
]);
