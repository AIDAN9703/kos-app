import { relations } from "drizzle-orm";
import { ownerAccounts } from "../tables/ownerAccounts.table";
import { ownerPayouts } from "../tables/ownerPayouts.table";
import { payments } from "../tables/payments.table";
import { tripBoats } from "../tables/tripBoats.table";

export const ownerPayoutsRelations = relations(ownerPayouts, ({ one }) => ({
  ownerAccount: one(ownerAccounts, {
    fields: [ownerPayouts.ownerAccountId],
    references: [ownerAccounts.id],
  }),
  tripBoat: one(tripBoats, {
    fields: [ownerPayouts.tripBoatId],
    references: [tripBoats.id],
  }),
  payment: one(payments, {
    fields: [ownerPayouts.paymentId],
    references: [payments.id],
  }),
  /** On a void row: the payout it cancels. */
  voidsPayout: one(ownerPayouts, {
    fields: [ownerPayouts.voidsPayoutId],
    references: [ownerPayouts.id],
  }),
}));
