import { relations } from "drizzle-orm";
import { tripBoatCrew } from "../tables/tripBoatCrew.table";
import { tripBoats } from "../tables/tripBoats.table";
import { users } from "../tables/users.table";

export const tripBoatCrewRelations = relations(tripBoatCrew, ({ one }) => ({
  tripBoat: one(tripBoats, {
    fields: [tripBoatCrew.tripBoatId],
    references: [tripBoats.id],
  }),
  user: one(users, {
    fields: [tripBoatCrew.userId],
    references: [users.id],
  }),
}));
