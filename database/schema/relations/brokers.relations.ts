import { relations } from "drizzle-orm";
import { brokers } from "../tables/brokers.table";
import { commissions } from "../tables/commissions.table";
import { trips } from "../tables/trips.table";
import { users } from "../tables/users.table";

export const brokersRelations = relations(brokers, ({ one, many }) => ({
  user: one(users, {
    fields: [brokers.userId],
    references: [users.id],
  }),
  /** Trips this broker brought in. */
  trips: many(trips),
  commissions: many(commissions),
}));
