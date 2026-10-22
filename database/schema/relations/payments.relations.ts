import { relations } from "drizzle-orm";
import { disputes } from "../tables/disputes.table";
import { ownerPayouts } from "../tables/ownerPayouts.table";
import { payments } from "../tables/payments.table";
import { refunds } from "../tables/refunds.table";
import { trips } from "../tables/trips.table";

export const paymentsRelations = relations(payments, ({ one, many }) => ({
  trip: one(trips, {
    fields: [payments.tripId],
    references: [trips.id],
  }),
  refunds: many(refunds),
  disputes: many(disputes),
  /** The owners' shares split from it. */
  ownerPayouts: many(ownerPayouts),
}));
