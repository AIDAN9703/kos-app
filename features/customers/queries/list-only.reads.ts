import { eq, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { customers } from "@/database/schema";
import { ADDED_SOURCE, IMPORT_SOURCE_PREFIX, NEWS_SOURCE } from "../domain/list-only";

/**
 * isListOnly (domain/list-only.ts) in SQL. `alias` is what the query calls
 * the customer table: "customer" in a drizzle query, the query's own alias in
 * a raw one. The columns are written in full because drizzle writes a
 * single-table query's own without their table, and inside a subquery they
 * would bind to the subquery's. `alias` is code, never input.
 */
export function listOnlySql(alias = "customer"): SQL<boolean> {
  const c = (column: string) => sql.raw(`"${alias}"."${column}"`);
  return sql<boolean>`(
    (${c("source")} IN (${NEWS_SOURCE}, ${ADDED_SOURCE}) OR ${c("source")} LIKE ${`${IMPORT_SOURCE_PREFIX}%`})
    AND ${c("user_id")} IS NULL
    AND NOT EXISTS (SELECT 1 FROM trip lo_t WHERE lo_t.customer_id = ${c("id")} AND NOT lo_t.hidden_until_paid)
    AND NOT EXISTS (SELECT 1 FROM inquiry lo_i WHERE lo_i.customer_id = ${c("id")})
  )`;
}

/** Whether this customer is only an address on the mailing list. False when there's no such customer. */
export async function isListOnlyCustomer(q: Queryable, customerId: string): Promise<boolean> {
  const [row] = await q
    .select({ listOnly: listOnlySql() })
    .from(customers)
    .where(eq(customers.id, customerId));
  return row?.listOnly ?? false;
}
