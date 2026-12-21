import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { PORTAL_ROLES, TRIP_CLAIM_ROLES } from "./permissions";
import { holdsAnyRoleSql } from "./role-sql";

/** The one way a query names roles: a list from the role table, each name passed as a value. */

const dialect = new PgDialect();
const render = (list: Parameters<typeof holdsAnyRoleSql>[1]) =>
  dialect.sqlToQuery(holdsAnyRoleSql(sql`u.role`, list));

describe("holdsAnyRoleSql", () => {
  it("matches a login holding any of the roles, each passed as a value", () => {
    expect(render(["admin", "superadmin"])).toMatchObject({
      sql: "(string_to_array(coalesce(u.role, ''), ',') && ARRAY[$1::text, $2::text])",
      params: ["admin", "superadmin"],
    });
  });

  it("holds nobody for an empty list", () => {
    expect(render([])).toMatchObject({ sql: "false", params: [] });
  });

  it("names the staff and the trip takers from the role table, the department roles included", () => {
    expect(render(PORTAL_ROLES).params).toEqual([
      "admin",
      "superadmin",
      "ops",
      "finance",
      "marketing",
    ]);
    expect(render(TRIP_CLAIM_ROLES).params).toEqual(["admin", "superadmin", "ops"]);
  });
});
