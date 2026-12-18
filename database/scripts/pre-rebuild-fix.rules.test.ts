import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exportFileName as preDropFileName, sameWords } from "./pre-drop-fix.rules";
import {
  COUNT_ORPHANS,
  COUNT_PAYOUTS_ON,
  COUNT_REFUNDS_ON,
  DELETE_ORPHANS,
  ORPHAN_WHERE,
  Refusal,
  SELECT_ORPHANS,
  exportFileName,
  exportLine,
  orphanPaymentsChoice,
  refusals,
  resolveTarget,
  standing,
  tally,
  type Counts,
} from "./pre-rebuild-fix.rules";
import { PROD_BRANCH } from "./target.rules";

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
const NONE: Counts = { orphans: 0, refundRows: 0, refundsOn: 0, payoutsOn: 0 };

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

  it("refuses when it can't tell: PROD_DATABASE_URL unset, or the variable named isn't set", () => {
    expect(() =>
      resolveTarget({
        prod: false,
        urlEnv: "DATABASE_URL",
        env: { DATABASE_URL: TRIAL },
        branch: neverAsked,
      })
    ).toThrow(/can't be ruled out/);
    expect(() => resolveTarget({ prod: false, urlEnv: "NOPE", env, branch: neverAsked })).toThrow(
      "NOPE is not set."
    );
  });

  it("prod: needs the host typed back, matched by endpoint, from the release branch", () => {
    const target = resolveTarget({ prod: true, confirmProd: PROD_HOST, env, branch: onRelease });
    expect(target).toMatchObject({ label: "prod" });
    expect(target.url.hostname).toBe(PROD_HOST);

    expect(() => resolveTarget({ prod: true, env, branch: onRelease })).toThrow(
      "Pass --confirm-prod=<prod host> to remove these payments on prod."
    );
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

  it("prod: refuses --url-env; and --confirm-prod without --prod", () => {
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
      resolveTarget({ prod: false, confirmProd: PROD_HOST, env, branch: neverAsked })
    ).toThrow(Refusal);
  });
});

describe("standing", () => {
  it("works only before the rebuild: the old tables there, nothing rebuilt", () => {
    expect(standing({ old: true, rebuilt: false })).toBe("before");
  });

  it("after the rebuild there is nothing for it to do", () => {
    expect(standing({ old: false, rebuilt: true })).toBe("rebuilt");
  });

  it("refuses a database that looks like neither, or like both", () => {
    expect(() => standing({ old: false, rebuilt: false })).toThrow(Refusal);
    expect(() => standing({ old: false, rebuilt: false })).toThrow(/neither/);
    expect(() => standing({ old: true, rebuilt: true })).toThrow(Refusal);
    expect(() => standing({ old: true, rebuilt: true })).toThrow(/at once/);
  });
});

describe("the condition", () => {
  it("a payment that pays for a booking, where no booking has that id, in any status", () => {
    expect(sameWords(ORPHAN_WHERE)).toBe(
      `p."payable_type" = 'BOOKING' ` +
        `AND NOT EXISTS (SELECT 1 FROM "booking" b WHERE b."id" = p."payable_id")`
    );
    expect(ORPHAN_WHERE).not.toMatch(/status/);
  });

  it("is the miss of 0087's own join: a payment is carried by its booking's row in the map", () => {
    const sql = sameWords(migration("0087_rebuild-data"));
    // R9: the charges, joined to the map by the booking they pay for.
    expect(sql).toContain(
      "FROM legacy_payment lp JOIN rebuild_booking_map map ON map.booking_id = lp.payable_id"
    );
    expect(sql).toContain("WHERE lp.payable_type = 'BOOKING' AND lp.payment_type <> 'REFUND';");
    // V1: the map is exactly the rows of booking, so no row in booking is no row in the map.
    expect(sql).toContain(
      "SELECT b.id::text FROM booking b WHERE NOT EXISTS " +
        "(SELECT 1 FROM rebuild_booking_map m WHERE m.booking_id = b.id) UNION ALL " +
        "SELECT m.booking_id::text FROM rebuild_booking_map m WHERE NOT EXISTS " +
        "(SELECT 1 FROM booking b WHERE b.id = m.booking_id)"
    );
    // V4: what the rebuild refuses on when a payment was carried nowhere.
    expect(sql).toContain("pg_temp.rb_check('V4 money received differs'");
    expect(sql).toContain(
      "FROM legacy_payment lp LEFT JOIN rebuild_payment_map pm ON pm.legacy_id = lp.id " +
        "WHERE pm.legacy_id IS NULL"
    );
  });

  it("reads the old payment table by the name 0084 takes from it", () => {
    expect(migration("0084_legacy-rename")).toContain(
      'ALTER TABLE "payment" RENAME TO "legacy_payment";'
    );
    for (const sql of [SELECT_ORPHANS, DELETE_ORPHANS, COUNT_ORPHANS, COUNT_REFUNDS_ON]) {
      expect(sql).toContain('FROM "payment" ');
      expect(sql).not.toContain("legacy_");
    }
    expect(COUNT_PAYOUTS_ON).toContain('FROM "owner_payout" ');
  });

  it("locks exactly those rows, each whole, and deletes them by id while each is still one", () => {
    expect(sameWords(SELECT_ORPHANS)).toBe(
      `SELECT p."id"::text AS id, p."status"::text AS status, p."payment_type"::text AS type, ` +
        `p."amount_cents"::text AS cents, to_jsonb(p) AS row ` +
        `FROM "payment" p WHERE ${sameWords(ORPHAN_WHERE)} ORDER BY 1 FOR UPDATE OF p`
    );
    expect(DELETE_ORPHANS).toBe(
      `DELETE FROM "payment" p WHERE p."id" = ANY($1::uuid[]) AND ${ORPHAN_WHERE}`
    );
    expect(COUNT_ORPHANS).toBe(`SELECT count(*) AS n FROM "payment" p WHERE ${ORPHAN_WHERE}`);
  });

  it("counts what points at them through the only two foreign keys to the old payment table", () => {
    expect(COUNT_REFUNDS_ON).toBe(
      `SELECT count(*) AS n FROM "payment" r WHERE r."refunded_payment_id" = ANY($1::uuid[])`
    );
    expect(COUNT_PAYOUTS_ON).toBe(
      `SELECT count(*) AS n FROM "owner_payout" o WHERE o."payment_id" = ANY($1::uuid[])`
    );
    // Every migration before the rebuild group: what they let point at a payment row.
    const { entries } = JSON.parse(
      readFileSync("./database/migrations/meta/_journal.json", "utf8")
    ) as { entries: { tag: string }[] };
    const rebuild = entries.findIndex((entry) => entry.tag === "0084_legacy-rename");
    expect(rebuild).toBeGreaterThan(0);
    const before = entries.slice(0, rebuild).map((entry) => migration(entry.tag));
    const pointers = before.flatMap((sql) =>
      [
        ...sql.matchAll(
          /ALTER TABLE "(\w+)" ADD CONSTRAINT "\w+" FOREIGN KEY \("(\w+)"\) REFERENCES "public"."payment"\("id"\) ON DELETE ([a-z ]+) ON UPDATE/g
        ),
      ].map((match) => `${match[1]}.${match[2]} ${match[3]}`)
    );
    // Both empty themselves when the row goes, which is why they are counted before the delete.
    expect(pointers).toEqual([
      "payment.refunded_payment_id set null",
      "owner_payout.payment_id set null",
    ]);
    // And no reference written any other way.
    const mentions = before.flatMap(
      (sql) => sql.match(/REFERENCES\s+("public"\.)?"?payment"?\s*\(/g) ?? []
    );
    expect(mentions).toHaveLength(pointers.length);
  });
});

describe("tally", () => {
  it("rows and cents per status, in the status's order, and nothing else of a row", () => {
    expect(
      tally([
        { status: "SUCCEEDED", cents: "150000" },
        { status: "PENDING", cents: "20000" },
        { status: "SUCCEEDED", cents: "5050" },
      ])
    ).toEqual([
      { status: "PENDING", rows: 1, cents: 20000 },
      { status: "SUCCEEDED", rows: 2, cents: 155050 },
    ]);
    expect(tally([])).toEqual([]);
  });
});

describe("orphanPaymentsChoice", () => {
  it("takes remove and nothing else", () => {
    expect(orphanPaymentsChoice(undefined)).toBeUndefined();
    expect(orphanPaymentsChoice("remove")).toBe("remove");
    expect(() => orphanPaymentsChoice("keep")).toThrow(Refusal);
    expect(() => orphanPaymentsChoice("delete")).toThrow(/takes one value: remove/);
    expect(() => orphanPaymentsChoice("")).toThrow(Refusal);
  });
});

describe("refusals", () => {
  it("nothing found: no refusal, with or without the choice", () => {
    expect(refusals(NONE, {})).toEqual([]);
    expect(refusals(NONE, { orphanPayments: "remove" })).toEqual([]);
  });

  it("a payment on a missing booking needs the choice, and the choice settles it", () => {
    const counts = { ...NONE, orphans: 2 };
    const [reason, ...rest] = refusals(counts, {});
    expect(reason).toMatch(/^2 payment row\(s\) pay for a booking that is gone/);
    expect(reason).toMatch(/--orphan-payments=remove/);
    expect(rest).toEqual([]);
    expect(refusals(counts, { orphanPayments: "remove" })).toEqual([]);
  });

  it("no flag gets a refund or an owner payout past", () => {
    const counts = { orphans: 3, refundRows: 1, refundsOn: 2, payoutsOn: 1 };
    const reasons = refusals(counts, { orphanPayments: "remove" });
    expect(reasons).toHaveLength(3);
    expect(reasons[0]).toMatch(/^1 of those row\(s\) are refunds \(payment_type REFUND\)/);
    expect(reasons[1]).toMatch(/^2 refund row\(s\) point at one of them \(payment\.refunded_/);
    expect(reasons[2]).toMatch(/^1 owner payout\(s\) point at one of them \(owner_payout\.pay/);
    for (const one of ["refundRows", "refundsOn", "payoutsOn"] as const) {
      expect(
        refusals({ ...NONE, orphans: 1, [one]: 1 }, { orphanPayments: "remove" })
      ).toHaveLength(1);
    }
  });

  it("says every reason at once", () => {
    const counts = { orphans: 2, refundRows: 0, refundsOn: 1, payoutsOn: 1 };
    expect(refusals(counts, {})).toHaveLength(3);
  });
});

describe("the export", () => {
  it("one line per row, whole: the pre-drop fix's line for a whole row", () => {
    const row = { id: "p1", payable_type: "BOOKING", amount_cents: 150000, notes: null };
    const line = exportLine({ id: "p1", row });
    expect(line).toBe(
      '{"table":"payment","id":"p1","column":"*","value":{"id":"p1","payable_type":"BOOKING",' +
        '"amount_cents":150000,"notes":null},"who":null}'
    );
    expect(JSON.parse(line).value).toEqual(row);
  });

  it("keeps a note with a line break as one line", () => {
    const line = exportLine({ id: "p1", row: { notes: "one\ntwo" } });
    expect(line.split("\n")).toHaveLength(1);
    expect(JSON.parse(line).value.notes).toBe("one\ntwo");
  });

  it("names the file as the pre-drop fix names its own, under its own name", () => {
    const host = "ep-prod-123-pooler.us-east-1.aws.neon.tech";
    const at = new Date("2026-12-20T03:04:05Z");
    expect(exportFileName(host, at)).toBe("pre-rebuild-fix-ep-prod-123-20261220030405.jsonl");
    expect(exportFileName(host, at)).toBe(
      preDropFileName(host, at).replace(/^pre-drop-fix-/, "pre-rebuild-fix-")
    );
  });
});
