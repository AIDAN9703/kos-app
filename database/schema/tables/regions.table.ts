import { sql } from "drizzle-orm";
import { boolean, check, pgTable, smallint, text } from "drizzle-orm/pg-core";
import { REGION_IDS } from "@/shared/domain/values";
import { createdAt, oneOf } from "../columns";

/** Where KOS runs trips: a short fixed list, seeded by 0086. Money is USD everywhere for now. */
export const regions = pgTable("region", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull(),                       // IANA
  currency: text("currency").notNull().default("USD"),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: smallint("sort_order").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [
  check("region_id_valid", oneOf(t.id, REGION_IDS)),
  check("region_currency_usd", sql`${t.currency} = 'USD'`),
]);
