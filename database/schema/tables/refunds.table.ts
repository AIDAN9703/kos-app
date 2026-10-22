import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { REFUND_KINDS, REFUND_REASONS, REFUND_STATUSES } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { payments } from "./payments.table";
import { users } from "./users.table";

/**
 * Money given back (REFUND), or a staff mistake undone (CORRECTION). Whether it lowers
 * the price is the trip_line of kind REFUND_CREDIT with this refund_id (0 … amount), not
 * a flag here.
 */
export const refunds = pgTable("refund", {
  id: pk(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "restrict" }),
  kind: text("kind", { enum: REFUND_KINDS }).notNull().default("REFUND"),
  amountCents: cents("amount_cents").notNull(),
  status: text("status", { enum: REFUND_STATUSES }).notNull(),
  reason: text("reason", { enum: REFUND_REASONS }).notNull(),
  note: text("note"),
  needsReview: boolean("needs_review").notNull().default(false),   // made in the Stripe Dashboard, not yet classified
  stripeRefundId: text("stripe_refund_id").unique(),
  decidedByUserId: uuid("decided_by_user_id").references(() => users.id, { onDelete: "set null" }),
  idempotencyKey: text("idempotency_key").unique(),
  refundedAt: ts("refunded_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("refund_payment_idx").on(t.paymentId),
  index("refund_review_idx").on(t.createdAt).where(sql`${t.needsReview}`),
  check("refund_kind_valid", oneOf(t.kind, REFUND_KINDS)),
  check("refund_status_valid", oneOf(t.status, REFUND_STATUSES)),
  check("refund_reason_valid", oneOf(t.reason, REFUND_REASONS)),
  check("refund_amount_positive", sql`${t.amountCents} > 0`),
  check("refund_succeeded_at", sql`${t.status} <> 'SUCCEEDED' OR ${t.refundedAt} IS NOT NULL`),
  check("refund_correction_shape", sql`${t.kind} <> 'CORRECTION' OR (${t.stripeRefundId} IS NULL AND ${t.status} = 'SUCCEEDED')`),
]);
