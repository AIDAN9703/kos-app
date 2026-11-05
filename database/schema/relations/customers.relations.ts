import { relations } from "drizzle-orm";
import { brokers } from "../tables/brokers.table";
import { customers } from "../tables/customers.table";
import { events } from "../tables/events.table";
import { inquiries } from "../tables/inquiries.table";
import { messages } from "../tables/messages.table";
import { trips } from "../tables/trips.table";
import { users } from "../tables/users.table";

export const customersRelations = relations(customers, ({ one, many }) => ({
  user: one(users, {
    fields: [customers.userId],
    references: [users.id],
  }),
  broker: one(brokers, {
    fields: [customers.brokerId],
    references: [brokers.id],
  }),
  inquiries: many(inquiries),
  trips: many(trips),
  messages: many(messages),
  events: many(events),
}));
