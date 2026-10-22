import { relations } from "drizzle-orm";
import { boatRates } from "../tables/boatRates.table";
import { boats } from "../tables/boats.table";
import { busyTimes } from "../tables/busyTimes.table";
import { events } from "../tables/events.table";
import { ownerAccounts } from "../tables/ownerAccounts.table";
import { ownerPayouts } from "../tables/ownerPayouts.table";
import { tripBoatCrew } from "../tables/tripBoatCrew.table";
import { tripBoats } from "../tables/tripBoats.table";
import { tripCosts } from "../tables/tripCosts.table";
import { tripLines } from "../tables/tripLines.table";
import { trips } from "../tables/trips.table";
import { users } from "../tables/users.table";

export const tripBoatsRelations = relations(tripBoats, ({ one, many }) => ({
  trip: one(trips, {
    fields: [tripBoats.tripId],
    references: [trips.id],
  }),
  boat: one(boats, {
    fields: [tripBoats.boatId],
    references: [boats.id],
  }),
  ownerAccount: one(ownerAccounts, {
    fields: [tripBoats.ownerAccountId],
    references: [ownerAccounts.id],
  }),
  rate: one(boatRates, {
    fields: [tripBoats.rateId],
    references: [boatRates.id],
  }),
  captain: one(users, {
    fields: [tripBoats.captainUserId],
    references: [users.id],
  }),
  /** The boat's calendar row (hold, clearing or trip). */
  busyTime: one(busyTimes),
  crew: many(tripBoatCrew),
  lines: many(tripLines),
  costs: many(tripCosts),
  payouts: many(ownerPayouts),
  events: many(events),
}));
