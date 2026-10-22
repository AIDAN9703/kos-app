import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { DISPUTE_STATUSES } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { payments } from "./payments.table";

/** A chargeback on a payment, as Stripe reports it. */
export const disputes = pgTable("dispute", {
  id: pk(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "restrict" }),
  stripeDisputeId: text("stripe_dispute_id").notNull().unique(),   // 'legacy:<payment id>' for history without one
  amountCents: cents("amount_cents").notNull(),
  status: text("status", { enum: DISPUTE_STATUSES }).notNull().default("OPEN"),
  reason: text("reason"),
  evidenceDueAt: ts("evidence_due_at"),
  openedAt: ts("opened_at").notNull(),
  closedAt: ts("closed_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("dispute_payment_idx").on(t.paymentId),
  index("dispute_open_idx").on(t.openedAt).where(sql`${t.status} = 'OPEN'`),
  check("dispute_status_valid", oneOf(t.status, DISPUTE_STATUSES)),
  check("dispute_amount_positive", sql`${t.amountCents} > 0`),
  check("dispute_closed", sql`(${t.status} = 'OPEN') = (${t.closedAt} IS NULL)`),
]);
