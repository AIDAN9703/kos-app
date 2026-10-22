import { relations } from "drizzle-orm";
import { boats } from "../tables/boats.table";
import { busyTimes } from "../tables/busyTimes.table";
import { tripBoats } from "../tables/tripBoats.table";

export const busyTimesRelations = relations(busyTimes, ({ one }) => ({
  boat: one(boats, {
    fields: [busyTimes.boatId],
    references: [boats.id],
  }),
  tripBoat: one(tripBoats, {
    fields: [busyTimes.tripBoatId],
    references: [tripBoats.id],
  }),
}));
