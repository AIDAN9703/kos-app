import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, smallint, text, unique, uuid } from "drizzle-orm/pg-core";
import { RATE_UNITS } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, updatedAt } from "../columns";
import { boats } from "./boats.table";
import { users } from "./users.table";

/** A boat's price for a length of trip (0087 copied the old pricing tiers with their ids). */
export const boatRates = pgTable("boat_rate", {
  id: pk(),
  boatId: uuid("boat_id").notNull().references(() => boats.id, { onDelete: "cascade" }),
  unit: text("unit", { enum: RATE_UNITS }).notNull(),
  quantity: integer("quantity").notNull(),                    // 4 HOUR, 1 DAY, 1 WEEK
  ownerNetCents: cents("owner_net_cents"),                    // null: KOS's own boat, or not filled in yet
  guestPriceCents: cents("guest_price_cents").notNull(),
  guestPriceSetByStaff: boolean("guest_price_set_by_staff").notNull().default(false),   // rule 3.4: an owner's net never overwrites it
  label: text("label"),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: smallint("sort_order").notNull().default(0),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique("boat_rate_length_unique").on(t.boatId, t.unit, t.quantity),
  index("boat_rate_boat_idx").on(t.boatId),
  check("boat_rate_unit_valid", oneOf(t.unit, RATE_UNITS)),
  check("boat_rate_quantity", sql`${t.quantity} > 0`),
  check("boat_rate_money", sql`${t.guestPriceCents} >= 0 AND coalesce(${t.ownerNetCents}, 0) >= 0`),
]);
