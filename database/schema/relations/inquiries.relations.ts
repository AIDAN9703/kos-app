import { relations } from "drizzle-orm";
import { boats } from "../tables/boats.table";
import { customers } from "../tables/customers.table";
import { events } from "../tables/events.table";
import { inquiries } from "../tables/inquiries.table";
import { messages } from "../tables/messages.table";
import { regions } from "../tables/regions.table";
import { trips } from "../tables/trips.table";
import { users } from "../tables/users.table";

export const inquiriesRelations = relations(inquiries, ({ one, many }) => ({
  customer: one(customers, {
    fields: [inquiries.customerId],
    references: [customers.id],
  }),
  region: one(regions, {
    fields: [inquiries.regionId],
    references: [regions.id],
  }),
  boat: one(boats, {
    fields: [inquiries.boatId],
    references: [boats.id],
  }),
  staffUser: one(users, {
    fields: [inquiries.staffUserId],
    references: [users.id],
  }),
  /** The trip it was converted into. */
  trip: one(trips),
  events: many(events),
  messages: many(messages),
}));
