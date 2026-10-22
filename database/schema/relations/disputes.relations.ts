import { relations } from "drizzle-orm";
import { disputes } from "../tables/disputes.table";
import { payments } from "../tables/payments.table";

export const disputesRelations = relations(disputes, ({ one }) => ({
  payment: one(payments, {
    fields: [disputes.paymentId],
    references: [payments.id],
  }),
}));
