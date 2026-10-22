import { pgTable, uuid } from "drizzle-orm/pg-core";
import { createdAt } from "../columns";
import { trips } from "./trips.table";

/** Old /bookings/proposal/<token> links, so they still lead to the trip. */
export const legacyQuoteLinks = pgTable("legacy_quote_link", {
  token: uuid("token").primaryKey(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
});
