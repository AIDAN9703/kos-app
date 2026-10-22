import { relations } from "drizzle-orm";
import { addOns } from "../tables/addOns.table";
import { boatRates } from "../tables/boatRates.table";
import { refunds } from "../tables/refunds.table";
import { tripBoats } from "../tables/tripBoats.table";
import { tripLines } from "../tables/tripLines.table";
import { trips } from "../tables/trips.table";

export const tripLinesRelations = relations(tripLines, ({ one }) => ({
  trip: one(trips, {
    fields: [tripLines.tripId],
    references: [trips.id],
  }),
  tripBoat: one(tripBoats, {
    fields: [tripLines.tripBoatId],
    references: [tripBoats.id],
  }),
  addOn: one(addOns, {
    fields: [tripLines.addOnId],
    references: [addOns.id],
  }),
  rate: one(boatRates, {
    fields: [tripLines.rateId],
    references: [boatRates.id],
  }),
  /** The refund a REFUND_CREDIT line lowers the price by. */
  refund: one(refunds, {
    fields: [tripLines.refundId],
    references: [refunds.id],
  }),
}));
