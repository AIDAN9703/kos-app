import { relations } from "drizzle-orm";
import { bookings } from "../tables/bookings.table";
import { legacyOwnerPayouts } from "../tables/legacyOwnerPayouts.table";
import { ownerAccounts } from "../tables/ownerAccounts.table";

/** Legacy owner payout relations (`legacy_owner_payout`, dropped in 0088). */
export const legacyOwnerPayoutsRelations = relations(legacyOwnerPayouts, ({ one }) => ({
  ownerAccount: one(ownerAccounts, {
    fields: [legacyOwnerPayouts.ownerAccountId],
    references: [ownerAccounts.id],
  }),
  booking: one(bookings, {
    fields: [legacyOwnerPayouts.bookingId],
    references: [bookings.id],
  }),
}));
