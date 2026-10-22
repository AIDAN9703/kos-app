import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { PAYOUT_METHODS, PAYOUT_STATUSES } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { ownerAccounts } from "./ownerAccounts.table";
import { payments } from "./payments.table";
import { tripBoats } from "./tripBoats.table";
import { users } from "./users.table";

/**
 * Every payout to an owner, keyed by trip boat (the old table is legacy_owner_payout;
 * its rows are copied with the same ids). A voided Zelle or outside-the-app payout is a
 * new negative row that points at it, never an edit.
 */
export const ownerPayouts = pgTable("owner_payout", {
  id: pk(),
  ownerAccountId: uuid("owner_account_id").notNull().references(() => ownerAccounts.id, { onDelete: "restrict" }),
  tripBoatId: uuid("trip_boat_id").notNull().references(() => tripBoats.id, { onDelete: "restrict" }),
  paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "set null" }),   // the guest payment it was split from
  amountCents: cents("amount_cents").notNull(),               // negative only on a void row
  method: text("method", { enum: PAYOUT_METHODS }).notNull(),
  status: text("status", { enum: PAYOUT_STATUSES }).notNull().default("PENDING"),
  stripeTransferId: text("stripe_transfer_id").unique(),
  stripePayoutId: text("stripe_payout_id"),
  reversedCents: cents("reversed_cents").notNull().default(0),
  failureReason: text("failure_reason"),
  reference: text("reference"),
  paidAt: ts("paid_at"),
  voidsPayoutId: uuid("voids_payout_id").references((): AnyPgColumn => ownerPayouts.id, { onDelete: "restrict" }).unique(),
  voidReason: text("void_reason"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("owner_payout_trip_boat_idx").on(t.tripBoatId),
  index("owner_payout_owner_idx").on(t.ownerAccountId),
  uniqueIndex("owner_payout_one_pending_idx").on(t.tripBoatId).where(sql`${t.status} = 'PENDING'`),
  uniqueIndex("owner_payout_split_idx").on(t.paymentId, t.tripBoatId).where(sql`${t.paymentId} IS NOT NULL`),
  check("owner_payout_method_valid", oneOf(t.method, PAYOUT_METHODS)),
  check("owner_payout_status_valid", oneOf(t.status, PAYOUT_STATUSES)),
  check("owner_payout_amount_sign", sql`(${t.voidsPayoutId} IS NULL AND ${t.amountCents} > 0)
    OR (${t.voidsPayoutId} IS NOT NULL AND ${t.amountCents} < 0 AND ${t.status} = 'PAID'
        AND ${t.method} IN ('ZELLE','OUTSIDE_APP') AND ${t.reversedCents} = 0 AND ${t.voidReason} IS NOT NULL)`),
  check("owner_payout_reversed_range", sql`${t.reversedCents} >= 0 AND (${t.reversedCents} = 0 OR ${t.reversedCents} <= ${t.amountCents})`),
  check("owner_payout_paid_at", sql`${t.status} <> 'PAID' OR ${t.paidAt} IS NOT NULL`),
]);
