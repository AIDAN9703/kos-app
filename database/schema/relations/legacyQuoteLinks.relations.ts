import { relations } from "drizzle-orm";
import { legacyQuoteLinks } from "../tables/legacyQuoteLinks.table";
import { trips } from "../tables/trips.table";

export const legacyQuoteLinksRelations = relations(legacyQuoteLinks, ({ one }) => ({
  trip: one(trips, {
    fields: [legacyQuoteLinks.tripId],
    references: [trips.id],
  }),
}));
