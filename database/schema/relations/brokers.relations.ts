import { relations } from "drizzle-orm";
import { brokers } from "../tables/brokers.table";
import { commissions } from "../tables/commissions.table";
import { customers } from "../tables/customers.table";
import { users } from "../tables/users.table";

export const brokersRelations = relations(brokers, ({ one, many }) => ({
  user: one(users, {
    fields: [brokers.userId],
    references: [users.id],
  }),
  /** Guests who are this broker's clients. */
  clients: many(customers),
  commissions: many(commissions),
}));
