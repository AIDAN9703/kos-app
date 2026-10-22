import { relations } from "drizzle-orm";
import { payments } from "../tables/payments.table";
import { refunds } from "../tables/refunds.table";
import { tripLines } from "../tables/tripLines.table";

export const refundsRelations = relations(refunds, ({ one }) => ({
  payment: one(payments, {
    fields: [refunds.paymentId],
    references: [payments.id],
  }),
  /** The REFUND_CREDIT line, when the refund lowers the price. */
  creditLine: one(tripLines),
}));
