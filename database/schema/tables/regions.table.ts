import { boolean, check, pgTable, smallint, text } from "drizzle-orm/pg-core";
import { REGION_IDS } from "@/shared/domain/values";
import { createdAt, oneOf } from "../columns";

/** Where KOS runs trips: a short fixed list, seeded by 0086. Money is USD everywhere for now. */
export const regions = pgTable("region", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  // IANA. A trip's figures are cut in it (due_on, sails_on) and nothing in the app changes it: a
  // writer that does must stamp trip.figures_stale_at on the trips that take their zone from it,
  // in the same transaction.
  timezone: text("timezone").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: smallint("sort_order").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [
  check("region_id_valid", oneOf(t.id, REGION_IDS)),
]);
