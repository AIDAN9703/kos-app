import { sql } from "drizzle-orm";
import { bigint, check, foreignKey, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { ownerPayoutMethodEnum, ownerPayoutStatusEnum } from "@/database/schema/enums";
import { bookings } from "./bookings.table";
import { legacyPayments } from "./legacyPayments.table";
import { ownerAccounts } from "./ownerAccounts.table";
import { users } from "./users.table";

/**
 * The old payouts table, renamed `legacy_owner_payout` by 0084 so the new
 * `owner_payout` (ownerPayouts.table.ts, keyed by trip boat) can take its name. 0087
 * copies its rows into the new table with the same ids, and 0088 drops it. Every
 * index and constraint name carries the legacy_ prefix (SCHEMA §7.1).
 *
 * Every payout to an owner for a charter. Direct deposit: when the guest
 * pays, the owner's share is transferred into their Stripe account and held
 * (one row per guest payment, HELD), then released to their bank the day
 * after the trip (PAID). Zelle: a payment the team records (PAID). What's
 * paid on a booking is its PAID rows less reversals
 * (booking_ops.sent_to_owner_cents follows it); what's owed comes from its
 * OWNER_PAYOUT expense lines.
 */
export const legacyOwnerPayouts = pgTable(
  "legacy_owner_payout",
  {
    id: uuid("id").defaultRandom().notNull().primaryKey(),
    ownerAccountId: uuid("owner_account_id")
      .notNull()
      .references(() => ownerAccounts.id, { onDelete: "restrict" }),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").default("USD").notNull(),
    method: ownerPayoutMethodEnum("method").notNull(),
    status: ownerPayoutStatusEnum("status").default("PENDING").notNull(),
    /** The Stripe transfer (tr_…), for Stripe payouts. */
    stripeTransferId: text("stripe_transfer_id").unique(),
    /** The guest payment this share was split from (direct deposit). */
    paymentId: uuid("payment_id"),
    /** Pulled back from the owner's Stripe account (a cancellation or a lower payout). */
    reversedCents: bigint("reversed_cents", { mode: "number" }).default(0).notNull(),
    /** The release to the owner's bank (po_…), on the owner's Stripe account. */
    stripePayoutId: text("stripe_payout_id"),
    /** What Stripe said when it refused. */
    failureReason: text("failure_reason"),
    /** A Zelle confirmation number or a note. */
    reference: text("reference"),
    paidAt: timestamp("paid_at", { mode: "date", withTimezone: true }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // Named as 0084 renamed it: drizzle would derive …_legacy_payment_id_fk.
    foreignKey({
      name: "legacy_owner_payout_payment_id_payment_id_fk",
      columns: [table.paymentId],
      foreignColumns: [legacyPayments.id],
    }).onDelete("set null"),
    index("legacy_owner_payout_booking_idx").on(table.bookingId),
    index("legacy_owner_payout_account_idx").on(table.ownerAccountId),
    check("legacy_owner_payout_amount_positive", sql`${table.amountCents} > 0`),
    // One Stripe payout in flight per charter: a double click can't send two.
    uniqueIndex("legacy_owner_payout_one_pending_idx")
      .on(table.bookingId)
      .where(sql`${table.status} = 'PENDING'`),
    // One split per guest payment: the webhook and the success page can't both send it.
    uniqueIndex("legacy_owner_payout_payment_idx")
      .on(table.paymentId)
      .where(sql`${table.paymentId} IS NOT NULL`),
    check("legacy_owner_payout_reversed_range", sql`${table.reversedCents} BETWEEN 0 AND ${table.amountCents}`),
  ]
);
