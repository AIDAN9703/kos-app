import { relations } from "drizzle-orm";
import { tripBoats } from "../tables/tripBoats.table";
import { tripCosts } from "../tables/tripCosts.table";
import { trips } from "../tables/trips.table";

export const tripCostsRelations = relations(tripCosts, ({ one }) => ({
  trip: one(trips, {
    fields: [tripCosts.tripId],
    references: [trips.id],
  }),
  tripBoat: one(tripBoats, {
    fields: [tripCosts.tripBoatId],
    references: [tripBoats.id],
  }),
}));
