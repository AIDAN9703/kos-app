import { relations } from "drizzle-orm";
import { boats } from "../tables/boats.table";
import { customers } from "../tables/customers.table";
import { events } from "../tables/events.table";
import { inquiries } from "../tables/inquiries.table";
import { ownerAccounts } from "../tables/ownerAccounts.table";
import { tripBoats } from "../tables/tripBoats.table";
import { trips } from "../tables/trips.table";
import { users } from "../tables/users.table";

export const eventsRelations = relations(events, ({ one }) => ({
  trip: one(trips, {
    fields: [events.tripId],
    references: [trips.id],
  }),
  tripBoat: one(tripBoats, {
    fields: [events.tripBoatId],
    references: [tripBoats.id],
  }),
  inquiry: one(inquiries, {
    fields: [events.inquiryId],
    references: [inquiries.id],
  }),
  customer: one(customers, {
    fields: [events.customerId],
    references: [customers.id],
  }),
  ownerAccount: one(ownerAccounts, {
    fields: [events.ownerAccountId],
    references: [ownerAccounts.id],
  }),
  boat: one(boats, {
    fields: [events.boatId],
    references: [boats.id],
  }),
  subjectUser: one(users, {
    fields: [events.subjectUserId],
    references: [users.id],
  }),
  actorUser: one(users, {
    fields: [events.actorUserId],
    references: [users.id],
  }),
}));
