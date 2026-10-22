import { relations } from "drizzle-orm";
import { brokers } from "../tables/brokers.table";
import { commissions } from "../tables/commissions.table";
import { customers } from "../tables/customers.table";
import { events } from "../tables/events.table";
import { inquiries } from "../tables/inquiries.table";
import { legacyQuoteLinks } from "../tables/legacyQuoteLinks.table";
import { messages } from "../tables/messages.table";
import { payments } from "../tables/payments.table";
import { regions } from "../tables/regions.table";
import { reviews } from "../tables/reviews.table";
import { tripBoats } from "../tables/tripBoats.table";
import { tripCosts } from "../tables/tripCosts.table";
import { tripLines } from "../tables/tripLines.table";
import { trips } from "../tables/trips.table";
import { users } from "../tables/users.table";

export const tripsRelations = relations(trips, ({ one, many }) => ({
  customer: one(customers, {
    fields: [trips.customerId],
    references: [customers.id],
  }),
  inquiry: one(inquiries, {
    fields: [trips.inquiryId],
    references: [inquiries.id],
  }),
  region: one(regions, {
    fields: [trips.regionId],
    references: [regions.id],
  }),
  staffUser: one(users, {
    fields: [trips.staffUserId],
    references: [users.id],
  }),
  broughtByBroker: one(brokers, {
    fields: [trips.broughtByBrokerId],
    references: [brokers.id],
  }),
  boats: many(tripBoats),
  lines: many(tripLines),
  costs: many(tripCosts),
  payments: many(payments),
  commissions: many(commissions),
  events: many(events),
  messages: many(messages),
  reviews: many(reviews),
  legacyQuoteLinks: many(legacyQuoteLinks),
}));
