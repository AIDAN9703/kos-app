import { sql } from "drizzle-orm";
import { boolean, check, index, integer, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { OFFER_OPEN_TO } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { marketingSchema } from "../marketing.schema";
import { customers } from "./customers.table";
import { users } from "./users.table";

/**
 * A code that takes a percent or an amount off a trip's charter, never off cleaning, add-ons, tax
 * or fees. A use is a trip with this offer (trip.offer_id), counted when it's needed and never
 * stored. Once any trip has it, its code, percent, amount, minimum and who it's for can't change:
 * a trip's code line is worked out from them again on every reprice.
 */
export const offers = marketingSchema.table("offer", {
  id: pk(),
  name: text("name").notNull(),                                // for the team only; guests see the code
  code: text("code").notNull().unique(),                       // HOLIDAY: always in capitals
  percentBps: integer("percent_bps"),                          // 1000 = 10% off the charter
  amountCents: cents("amount_cents"),                          // or this much off the charter
  minCharterCents: cents("min_charter_cents"),                 // an amount only works on a charter of at least this
  openTo: text("open_to", { enum: OFFER_OPEN_TO }).notNull(),  // PICKED: the customers in offer_guest
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at"),                                       // "Book by": the last second of that day on the team's clock
  maxUses: integer("max_uses"),                                // null: no limit
  showOnSite: boolean("show_on_site").notNull().default(false),
  turnedOffAt: ts("turned_off_at"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("offer_code_format", sql`${t.code} ~ '^[A-Z0-9]{4,20}$'`),
  check("offer_open_to_valid", oneOf(t.openTo, OFFER_OPEN_TO)),
  check("offer_one_price", sql`num_nonnulls(${t.percentBps}, ${t.amountCents}) = 1`),
  check("offer_percent_range", sql`${t.percentBps} IS NULL OR ${t.percentBps} BETWEEN 100 AND 5000`),
  check("offer_amount", sql`${t.amountCents} IS NULL OR ${t.amountCents} > 0`),
  check("offer_minimum", sql`(${t.amountCents} IS NULL) = (${t.minCharterCents} IS NULL)
    AND (${t.minCharterCents} IS NULL OR ${t.minCharterCents} > ${t.amountCents})`),
  check("offer_dates", sql`${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`),
  check("offer_max_uses", sql`${t.maxUses} IS NULL OR ${t.maxUses} > 0`),
]);

/** Who may use an offer that's open to PICKED. */
export const offerGuests = marketingSchema.table("offer_guest", {
  offerId: uuid("offer_id").notNull().references(() => offers.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
}, (t) => [
  primaryKey({ name: "offer_guest_pk", columns: [t.offerId, t.customerId] }),
  index("offer_guest_customer_idx").on(t.customerId),
]);
