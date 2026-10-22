import { relations } from "drizzle-orm";
import { customers } from "../tables/customers.table";
import { inquiries } from "../tables/inquiries.table";
import { messages } from "../tables/messages.table";
import { ownerAccounts } from "../tables/ownerAccounts.table";
import { trips } from "../tables/trips.table";

export const messagesRelations = relations(messages, ({ one }) => ({
  customer: one(customers, {
    fields: [messages.customerId],
    references: [customers.id],
  }),
  trip: one(trips, {
    fields: [messages.tripId],
    references: [trips.id],
  }),
  inquiry: one(inquiries, {
    fields: [messages.inquiryId],
    references: [inquiries.id],
  }),
  ownerAccount: one(ownerAccounts, {
    fields: [messages.ownerAccountId],
    references: [ownerAccounts.id],
  }),
}));
