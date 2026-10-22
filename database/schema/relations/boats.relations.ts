import { relations } from 'drizzle-orm';
import { boats } from '../tables/boats.table';
import { boatPricingTiers } from '../tables/boatPricingTiers.table';
import { boatBlocking } from '../tables/boatBlocking.table';
import { boatExternalCalendars } from '../tables/boatExternalCalendar.table';
import { bookings } from '../tables/bookings.table';
import { reviews } from '../tables/reviews.table';
import { boatMakes } from '../tables/boatMakes.table';
import { boatModels } from '../tables/boatModels.table';
import { ownerAccounts } from '../tables/ownerAccounts.table';
import { regions } from '../tables/regions.table';
import { boatRates } from '../tables/boatRates.table';
import { busyTimes } from '../tables/busyTimes.table';
import { tripBoats } from '../tables/tripBoats.table';
// Relations for boats table
export const boatsRelations = relations(boats, ({ one, many }) => ({
  ownerAccount: one(ownerAccounts, {
    fields: [boats.ownerAccountId],
    references: [ownerAccounts.id],
  }),
  make: one(boatMakes, {
    fields: [boats.makeId],
    references: [boatMakes.id],
  }),
  model: one(boatModels, {
    fields: [boats.modelId],
    references: [boatModels.id],
  }),
  region: one(regions, {
    fields: [boats.regionId],
    references: [regions.id],
  }),
  rates: many(boatRates),
  busyTimes: many(busyTimes),
  tripBoats: many(tripBoats),
  pricingTiers: many(boatPricingTiers),
  blocking: many(boatBlocking),
  externalCalendars: many(boatExternalCalendars),
  bookings: many(bookings),
  reviews: many(reviews),
}));


