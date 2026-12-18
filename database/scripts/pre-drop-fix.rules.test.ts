import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CLEARS,
  GUARD_0088,
  GUARD_0088_WHERE,
  GUARD_0100,
  GUARD_0102,
  PROD_BRANCH,
  Refusal,
  exportFileName,
  exportLine,
  guardCondition,
  guardListWhere,
  inactiveLoginsChoice,
  refusals,
  resolveTarget,
  sameWords,
  selectHeld,
  tally,
  updateHeld,
  type Counts,
} from "./pre-drop-fix.rules";

const PROD = "postgresql://u:p@ep-prod-123-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";
const TRIAL = "postgresql://u:p@ep-trial-456-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";
const REHEARSAL = "postgresql://u:p@ep-rh-789.us-east-1.aws.neon.tech/neondb?sslmode=require";
const PROD_HOST = "ep-prod-123.us-east-1.aws.neon.tech";
const env = { DATABASE_URL: TRIAL, PROD_DATABASE_URL: PROD, REHEARSAL_DATABASE_URL: REHEARSAL };
const onRelease = () => PROD_BRANCH;
const neverAsked = () => {
  throw new Error("the branch was asked for");
};

const migration = (tag: string) => readFileSync(`./database/migrations/${tag}.sql`, "utf8");
const NONE: Counts = {
  reviews: 0,
  inactiveLogins: 0,
  cancelledCampaigns: 0,
  outsideAppOwners: 0,
  workedCommissions: 0,
};

describe("resolveTarget", () => {
  it("a rehearsal: the variable named, on its direct host, without asking for the branch", () => {
    const target = resolveTarget({
      prod: false,
      urlEnv: "REHEARSAL_DATABASE_URL",
      env,
      branch: neverAsked,
    });
    expect(target.label).toBe("REHEARSAL_DATABASE_URL");
    expect(target.url.hostname).toBe("ep-rh-789.us-east-1.aws.neon.tech");
  });

  it("refuses a run that names no database: DATABASE_URL is never the default", () => {
    expect(() => resolveTarget({ prod: false, env, branch: neverAsked })).toThrow(
      /Name the database: --url-env <NAME>/
    );
  });

  it("refuses the prod host under any other name", () => {
    expect(() =>
      resolveTarget({
        prod: false,
        urlEnv: "REHEARSAL_DATABASE_URL",
        env: { ...env, REHEARSAL_DATABASE_URL: PROD.replace("-pooler", "") },
        branch: neverAsked,
      })
    ).toThrow(/is the prod database/);
  });

  it("refuses when PROD_DATABASE_URL is unset: the prod host can't be ruled out", () => {
    expect(() =>
      resolveTarget({
        prod: false,
        urlEnv: "DATABASE_URL",
        env: { DATABASE_URL: TRIAL },
        branch: neverAsked,
      })
    ).toThrow(/can't be ruled out/);
  });

  it("refuses a variable that isn't set", () => {
    expect(() => resolveTarget({ prod: false, urlEnv: "NOPE", env, branch: neverAsked })).toThrow(
      "NOPE is not set."
    );
  });

  it("prod: needs the host typed back, matched by endpoint, from the release branch", () => {
    const target = resolveTarget({ prod: true, confirmProd: PROD_HOST, env, branch: onRelease });
    expect(target).toMatchObject({ label: "prod" });
    expect(target.url.hostname).toBe(PROD_HOST);

    expect(() => resolveTarget({ prod: true, env, branch: onRelease })).toThrow(/--confirm-prod=/);
    expect(() =>
      resolveTarget({
        prod: true,
        confirmProd: "ep-trial-456.us-east-1.aws.neon.tech",
        env,
        branch: onRelease,
      })
    ).toThrow(/doesn't match/);
    expect(() =>
      resolveTarget({ prod: true, confirmProd: PROD_HOST, env, branch: () => "redesign" })
    ).toThrow(/from clean-branch only \(this is redesign\)/);
  });

  it("prod: refuses --url-env, and a missing PROD_DATABASE_URL", () => {
    expect(() =>
      resolveTarget({
        prod: true,
        urlEnv: "REHEARSAL_DATABASE_URL",
        confirmProd: PROD_HOST,
        env,
        branch: onRelease,
      })
    ).toThrow(/--url-env is for other databases/);
    expect(() =>
      resolveTarget({
        prod: true,
        confirmProd: PROD_HOST,
        env: { DATABASE_URL: TRIAL },
        branch: onRelease,
      })
    ).toThrow("PROD_DATABASE_URL is not set.");
  });

  it("refuses --confirm-prod without --prod", () => {
    expect(() =>
      resolveTarget({ prod: false, confirmProd: PROD_HOST, env, branch: neverAsked })
    ).toThrow(Refusal);
  });
});

describe("the guards", () => {
  it("GUARD_0100 is 0100's condition, word for word", () => {
    expect(sameWords(GUARD_0100)).toBe(sameWords(guardCondition(migration("0100_unused_schema"))));
  });

  it("GUARD_0102 is 0102's condition, word for word", () => {
    expect(sameWords(GUARD_0102)).toBe(sameWords(guardCondition(migration("0102_unused_values"))));
  });

  it("guardCondition refuses a file with no guard", () => {
    expect(() => guardCondition('DROP TABLE "review";')).toThrow(/no guard/);
  });

  it("GUARD_0088_WHERE is the WHERE of 0088's guard, word for word", () => {
    expect(sameWords(GUARD_0088_WHERE)).toBe(
      sameWords(guardListWhere(migration("0088_drop-legacy")))
    );
  });

  it("GUARD_0088 holds when 0088's list would have anyone on it", () => {
    expect(GUARD_0088).toBe(`EXISTS (SELECT 1 FROM "user" u WHERE ${GUARD_0088_WHERE})`);
  });

  it("guardListWhere wants the whole of 0088's guard, not only its WHERE", () => {
    const sql = migration("0088_drop-legacy");
    const changed = (from: string, to: string) => {
      expect(sql).toContain(from);
      return sql.replace(from, to);
    };
    // Another table, a list that can be NULL with rows on it, the refusal turned round.
    for (const other of [
      changed('FROM "user" u', 'FROM "customer" u'),
      changed("ORDER BY u.id) INTO", "ORDER BY u.id) FILTER (WHERE false) INTO"),
      changed("IF missing IS NOT NULL THEN", "IF missing IS NULL THEN"),
    ]) {
      expect(() => guardListWhere(other)).toThrow(/no guard/);
    }
  });

  it("guardListWhere refuses a guard of the other shape, and guardCondition 0088's", () => {
    expect(() => guardListWhere(migration("0100_unused_schema"))).toThrow(/no guard/);
    expect(() => guardCondition(migration("0088_drop-legacy"))).toThrow(/no guard/);
  });

  it("the checks at 0087 count the same logins, so their count is the fix's", () => {
    const checks = readFileSync("./database/scripts/cutover-checks-0087.sql", "utf8");
    expect(sameWords(checks)).toContain(
      `count(*) FROM "user" u WHERE ${sameWords(GUARD_0088_WHERE)} UNION ALL`
    );
  });
});

describe("CLEARS", () => {
  /** Every quoted column 0100's guard reads on a table. */
  const guarded = (table: string): string[] => {
    const clause = new RegExp(`FROM "${table}"\\s+WHERE([\\s\\S]*?)\\)\\s*(?:OR EXISTS|$)`).exec(
      GUARD_0100
    );
    return [...new Set([...(clause?.[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]))].sort();
  };
  const of0100 = CLEARS.filter((c) => c.migration === "0100");
  const cleared = (table: string) =>
    of0100
      .filter((c) => c.table === table)
      .map((c) => c.column)
      .sort();

  it.each(["boat", "user", "captain_profile"])(
    "clears every column 0100's guard reads on %s, and no other",
    (table) => {
      expect(guarded(table).length).toBeGreaterThan(0);
      expect(cleared(table)).toEqual(guarded(table));
    }
  );

  it("clears only columns 0100 goes on to drop", () => {
    const sql = migration("0100_unused_schema");
    expect(of0100.length).toBeGreaterThan(0);
    for (const c of of0100) {
      expect(sql).toContain(`ALTER TABLE "${c.table}" DROP COLUMN "${c.column}";`);
    }
  });

  it("for 0088, clears the one column its guard reads on user, which 0088 goes on to drop", () => {
    const of0088 = CLEARS.filter((c) => c.migration === "0088");
    expect(of0088.map((c) => `${c.table}.${c.column}`)).toEqual(["user.stripe_customer_id"]);
    const read = [...GUARD_0088_WHERE.matchAll(/\bu\.([a-z_]+)/g)].map((m) => m[1]);
    expect([...new Set(read)]).toEqual(["stripe_customer_id"]);
    expect(migration("0088_drop-legacy")).toMatch(
      /\nALTER TABLE "user" [^;]*DROP COLUMN "stripe_customer_id"[,;]/
    );
  });

  it("clears a Stripe customer id on exactly the logins 0088's guard lists", () => {
    const stripe = CLEARS.find((c) => c.column === "stripe_customer_id");
    if (!stripe) throw new Error("stripe_customer_id isn't cleared");
    expect(stripe).toMatchObject({ migration: "0088", cleared: "NULL", who: `t."email"` });
    // The guard's own rows, in its own words: an id a customer row has is not held.
    expect(stripe.held).toBe(`t."id" IN (SELECT u.id FROM "user" u WHERE ${GUARD_0088_WHERE})`);
    const listed =
      `t."id" IN (SELECT u.id FROM "user" u ` +
      `WHERE nullif(btrim(u.stripe_customer_id), '') IS NOT NULL ` +
      `AND NOT EXISTS (SELECT 1 FROM customer c WHERE c.stripe_customer_id = btrim(u.stripe_customer_id)))`;
    expect(sameWords(selectHeld(stripe))).toBe(
      `SELECT t."id"::text AS id, to_jsonb(t."stripe_customer_id") AS value, t."email" AS who ` +
        `FROM "user" t WHERE ${listed} ORDER BY 1 FOR UPDATE OF t`
    );
    expect(sameWords(updateHeld(stripe))).toBe(
      `UPDATE "user" t SET "stripe_customer_id" = NULL WHERE ${listed}`
    );
  });

  it("never names a column twice", () => {
    const names = CLEARS.map((c) => `${c.table}.${c.column}`);
    expect(new Set(names).size).toBe(names.length);
  });

  it("exports under a lock exactly the rows it then clears", () => {
    const terms = CLEARS.find((c) => c.column === "terms_accepted_at");
    if (!terms) throw new Error("terms_accepted_at isn't cleared");
    expect(selectHeld(terms)).toBe(
      `SELECT t."id"::text AS id, to_jsonb(t."terms_accepted_at") AS value, t."email" AS who ` +
        `FROM "user" t WHERE t."terms_accepted_at" IS NOT NULL ORDER BY 1 FOR UPDATE OF t`
    );
    expect(updateHeld(terms)).toBe(
      `UPDATE "user" t SET "terms_accepted_at" = NULL WHERE t."terms_accepted_at" IS NOT NULL`
    );
    for (const c of CLEARS) {
      expect(selectHeld(c)).toContain(`WHERE ${c.held} ORDER BY`);
      expect(updateHeld(c).endsWith(`WHERE ${c.held}`)).toBe(true);
    }
  });

  it("leaves an empty list alone (the guard counts entries) and clears a count to 0", () => {
    const languages = CLEARS.find((c) => c.column === "languages");
    expect(languages?.held).toBe(`coalesce(cardinality(t."languages"), 0) > 0`);
    const trips = CLEARS.find((c) => c.column === "total_trips_completed");
    expect(trips).toMatchObject({
      held: `coalesce(t."total_trips_completed", 0) <> 0`,
      cleared: "0",
    });
  });
});

describe("refusals", () => {
  it("nothing to decide: no refusal", () => {
    expect(refusals(NONE, { deleteReviews: false })).toEqual([]);
  });

  it("a login that isn't ACTIVE needs the choice, and either choice settles it", () => {
    const counts = { ...NONE, inactiveLogins: 1 };
    const [reason, ...rest] = refusals(counts, { deleteReviews: false });
    expect(reason).toMatch(/--inactive-logins=deactivate/);
    expect(reason).toMatch(/--inactive-logins=activate/);
    expect(rest).toEqual([]);
    expect(refusals(counts, { inactiveLogins: "deactivate", deleteReviews: false })).toEqual([]);
    expect(refusals(counts, { inactiveLogins: "activate", deleteReviews: false })).toEqual([]);
  });

  it("reviews need --delete-reviews", () => {
    const counts = { ...NONE, reviews: 3 };
    expect(refusals(counts, { deleteReviews: false })[0]).toMatch(/3 review\(s\)/);
    expect(refusals(counts, { deleteReviews: true })).toEqual([]);
  });

  it("no flag gets past 0102's other three clauses", () => {
    const counts = { ...NONE, cancelledCampaigns: 1, outsideAppOwners: 2, workedCommissions: 3 };
    const reasons = refusals(counts, { inactiveLogins: "activate", deleteReviews: true });
    expect(reasons).toHaveLength(3);
    expect(reasons.join("\n")).toMatch(/CANCELLED[\s\S]*OUTSIDE_APP[\s\S]*WORKED/);
  });

  it("says every reason at once", () => {
    const counts = { ...NONE, reviews: 1, inactiveLogins: 1, workedCommissions: 1 };
    expect(refusals(counts, { deleteReviews: false })).toHaveLength(3);
  });
});

describe("inactiveLoginsChoice", () => {
  it("takes the two choices and nothing else", () => {
    expect(inactiveLoginsChoice(undefined)).toBeUndefined();
    expect(inactiveLoginsChoice("deactivate")).toBe("deactivate");
    expect(inactiveLoginsChoice("activate")).toBe("activate");
    expect(() => inactiveLoginsChoice("ban")).toThrow(Refusal);
    expect(() => inactiveLoginsChoice("")).toThrow(Refusal);
  });
});

describe("the export", () => {
  it("one line per value: table, row id, column, value, who", () => {
    const line = exportLine({
      table: "captain_profile",
      id: "u1",
      column: "emergency_contact_phone",
      value: "+1 305 555 0100",
      who: "cap@example.com",
    });
    expect(line).toBe(
      '{"table":"captain_profile","id":"u1","column":"emergency_contact_phone",' +
        '"value":"+1 305 555 0100","who":"cap@example.com"}'
    );
    expect(line).not.toContain("\n");
  });

  it("keeps a list, a date and a line break as one line each", () => {
    const row = { table: "captain_profile", id: "u1", who: null };
    expect(
      JSON.parse(exportLine({ ...row, column: "languages", value: ["en", "es"] })).value
    ).toEqual(["en", "es"]);
    expect(exportLine({ ...row, column: "bio", value: "one\ntwo" }).split("\n")).toHaveLength(1);
  });

  it("names the file by the host's first label and the time, never the whole URL", () => {
    const name = exportFileName(
      "ep-prod-123-pooler.us-east-1.aws.neon.tech",
      new Date("2026-12-20T03:04:05Z")
    );
    expect(name).toBe("pre-drop-fix-ep-prod-123-20261220030405.jsonl");
  });

  it("tallies values per table and column", () => {
    const row = { id: "1", value: 1, who: null };
    expect(
      tally([
        { ...row, table: "user", column: "terms_accepted_at" },
        { ...row, table: "user", column: "terms_accepted_at" },
        { ...row, table: "boat", column: "total_reviews" },
      ])
    ).toEqual([
      { what: "user.terms_accepted_at", values: 2 },
      { what: "boat.total_reviews", values: 1 },
    ]);
  });
});
