import { relations } from "drizzle-orm";
import { brokers } from "../tables/brokers.table";
import { commissions } from "../tables/commissions.table";
import { trips } from "../tables/trips.table";

export const commissionsRelations = relations(commissions, ({ one }) => ({
  trip: one(trips, {
    fields: [commissions.tripId],
    references: [trips.id],
  }),
  broker: one(brokers, {
    fields: [commissions.brokerId],
    references: [brokers.id],
  }),
}));
