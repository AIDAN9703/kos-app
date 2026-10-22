import { pgTable, smallint, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, pk } from "../columns";
import { tripBoats } from "./tripBoats.table";
import { users } from "./users.table";

/** Who crews a trip boat (from booking_crew). What they cost is a trip_cost. */
export const tripBoatCrew = pgTable("trip_boat_crew", {
  id: pk(),
  tripBoatId: uuid("trip_boat_id").notNull().references(() => tripBoats.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role"),
  sortOrder: smallint("sort_order").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("trip_boat_crew_unique").on(t.tripBoatId, t.userId)]);
