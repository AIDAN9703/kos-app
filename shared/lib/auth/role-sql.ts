import { sql, type AnyColumn, type SQL, type SQLWrapper } from "drizzle-orm";
import type { Role } from "./permissions";

/**
 * WHERE clause: a login's roles (user.role, comma-separated, or a query's
 * alias of it) include any of `list`. The lists come from the role table
 * (PORTAL_ROLES, TRIP_CLAIM_ROLES in permissions.ts), so no query types a
 * role name, and a new role that holds the permission is counted with no
 * query to change. An empty list holds nobody.
 */
export function holdsAnyRoleSql(roleColumn: AnyColumn | SQLWrapper, list: readonly Role[]): SQL {
  if (list.length === 0) return sql`false`;
  const names = sql.join(
    list.map((role) => sql`${role}::text`),
    sql`, `
  );
  return sql`(string_to_array(coalesce(${roleColumn}, ''), ',') && ARRAY[${names}])`;
}
