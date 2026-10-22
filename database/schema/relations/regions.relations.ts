import { relations } from "drizzle-orm";
import { boats } from "../tables/boats.table";
import { inquiries } from "../tables/inquiries.table";
import { regions } from "../tables/regions.table";
import { trips } from "../tables/trips.table";

export const regionsRelations = relations(regions, ({ many }) => ({
  boats: many(boats),
  inquiries: many(inquiries),
  trips: many(trips),
}));
