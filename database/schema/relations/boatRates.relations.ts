import { relations } from "drizzle-orm";
import { boatRates } from "../tables/boatRates.table";
import { boats } from "../tables/boats.table";

export const boatRatesRelations = relations(boatRates, ({ one }) => ({
  boat: one(boats, {
    fields: [boatRates.boatId],
    references: [boats.id],
  }),
}));
