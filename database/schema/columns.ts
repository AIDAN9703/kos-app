import { sql, type SQL } from "drizzle-orm";
import { bigint, timestamp, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Column helpers for the rebuild's tables (SCHEMA §1). Money is integer cents in a
 * bigint read as a number; times are timestamptz read as Date.
 */
export const pk = () => uuid("id").defaultRandom().primaryKey();
export const ts = (name: string) => timestamp(name, { mode: "date", withTimezone: true });
export const cents = (name: string) => bigint(name, { mode: "number" });            // integer cents, always
export const createdAt = () => ts("created_at").defaultNow().notNull();
export const updatedAt = () => ts("updated_at").defaultNow().notNull();
/** CHECK (col IN ('A','B')). A NULL passes, so it works for nullable columns too. */
export const oneOf = (column: AnyPgColumn, values: readonly string[]): SQL =>
  sql`${column} IN (${sql.raw(values.map((v) => `'${v}'`).join(", "))})`;
