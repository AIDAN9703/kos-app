import { QueryBuilder } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { users } from "@/database/schema";
import { onOwnerTeamSql } from "./login-history.reads";

describe("onOwnerTeamSql", () => {
  it("names the outer row's table, even in a select from one table", () => {
    const { sql } = new QueryBuilder()
      .select({ yes: onOwnerTeamSql(users.id) })
      .from(users)
      .toSQL();
    expect(sql).toContain('om.user_id = "user"."id"');
  });

  it("sends an id as a parameter", () => {
    const { sql, params } = new QueryBuilder()
      .select({ yes: onOwnerTeamSql("a-login-id") })
      .from(users)
      .toSQL();
    expect(sql).toContain("om.user_id = $1");
    expect(params).toEqual(["a-login-id"]);
  });
});
