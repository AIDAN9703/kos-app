#!/usr/bin/env tsx
/**
 * Clears the trial's test people and boats, from a list kept outside the repo.
 *
 *   npx tsx database/scripts/clear-trial-test-data.ts --list <path>           dry run
 *   npx tsx database/scripts/clear-trial-test-data.ts --list <path> --apply   does it
 *
 * The list is JSON, outside the repo (the repo is public: no one's email or
 * name is written here). It names each row by id, with what that row should
 * hold to cross-check it (a name, an email, the value a fix expects):
 *
 *   boats:            [{ id, name }]                      deleted
 *   owners:           [{ id, name }]                      deleted, after their listed boats
 *   guests:           [{ id, name, email, userId, accept? }]  guest records (customer), deleted
 *   logins:           [{ id, name, email }]               deleted, after their guest records
 *   retireBrokers:    [{ id, name, userId }]              broker records set inactive
 *   clearLoginPhones: [{ id, name, phone }]               a login's placeholder phone cleared
 *   clearGuestPhones: [{ id, name, phone }]               a guest record's placeholder phone cleared
 *   boatLengths:      [{ id, name, fromFt, toFt }]        a boat's length corrected
 *
 * `accept: ["on the list"]` on a guest record lets that one kind of history
 * go for that row only (a seed address with an old unsubscribe), said in the
 * output; anything else it has still refuses the run.
 *
 * A row that doesn't hold what the list says refuses the whole run. A row
 * that isn't there any more, or a change already made, is reported and
 * skipped, so a second run finds nothing to do.
 *
 * Every run is one transaction, each listed row locked (FOR UPDATE) and its
 * history checked under the lock; any history refuses the whole run (never a
 * row skipped and the rest done). The dry run does everything, prints each
 * row, its history, what goes with it and the totals before and after, then
 * rolls back; --apply commits. The history rules are the app's own deletes,
 * one for one:
 *   - a login: loginHasNoRecords (features/users/queries/login-history.reads.ts),
 *     apart from its listed guest record, and not on an owner's team; one
 *     with a broker record or an unlisted guest record is refused here;
 *   - a guest record: guestHistory and guestDeleteBlock
 *     (features/customers/queries/customers.reads.ts, domain/guest-delete.ts),
 *     a broker's client refused here too, and so is one with a yes to
 *     marketing email or a Resend contact: the app takes a deleted guest out
 *     of Resend, and this script can't;
 *   - a boat: its trips, leads and events;
 *   - an owner: KOS's own, boats not on the list, trips, payouts, its team.
 * Keep the SQL below the same as those when they change.
 *
 * It refuses the prod host, and with PROD_DATABASE_URL unset it can't tell,
 * so it refuses then too. It prints the host only, never the URL.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";
import { z } from "zod";
import { EVENT_TYPES } from "../../shared/domain/event-types";

config({ path: ".env.local", quiet: true });

const NEON_DOMAIN = ".neon.tech";

class Refusal extends Error {}

// ---------------------------------------------------------------------------
// The guard (as set-super-admin.ts)
// ---------------------------------------------------------------------------

/** The direct host, without Neon's PgBouncer; lower case, no trailing dot. */
function directHost(hostname: string): string {
  const [first, ...rest] = hostname.toLowerCase().replace(/\.$/, "").split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

/** Whether two hosts reach one database (Neon routes by the endpoint id in the first label). */
function sameEndpoint(a: string, b: string): boolean {
  const [hostA, hostB] = [directHost(a), directHost(b)];
  if (hostA.endsWith(NEON_DOMAIN) && hostB.endsWith(NEON_DOMAIN)) {
    return hostA.split(".")[0] === hostB.split(".")[0];
  }
  return hostA === hostB;
}

function directUrl(envName: string): URL {
  const value = process.env[envName];
  if (!value) throw new Refusal(`${envName} is not set.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Refusal(`${envName} is not a valid URL.`);
  }
  url.hostname = directHost(url.hostname);
  return url;
}

/** Neon's sslmode and channel_binding, said in pg's terms (as the migration runner does). */
function clientConfig(url: URL): ClientConfig {
  const clean = new URL(url);
  const sslmode = clean.searchParams.get("sslmode");
  const channelBinding = clean.searchParams.get("channel_binding");
  clean.searchParams.delete("sslmode");
  clean.searchParams.delete("channel_binding");
  return {
    connectionString: clean.toString(),
    ssl: sslmode != null && sslmode !== "disable",
    enableChannelBinding: channelBinding === "require" || channelBinding === "prefer",
  };
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

const id = z.string().guid();
const name = z.string().min(1);
const listSchema = z
  .object({
    boats: z.array(z.object({ id, name }).strict()).default([]),
    owners: z.array(z.object({ id, name }).strict()).default([]),
    guests: z
      .array(
        z
          .object({
            id,
            name,
            email: z.string().nullable(),
            userId: id.nullable(),
            accept: z.array(z.enum(["on the list"])).optional(),
          })
          .strict()
      )
      .default([]),
    logins: z.array(z.object({ id, name, email: z.string().min(3) }).strict()).default([]),
    retireBrokers: z.array(z.object({ id, name, userId: id.nullable() }).strict()).default([]),
    clearLoginPhones: z
      .array(z.object({ id, name, phone: z.string().min(1) }).strict())
      .default([]),
    clearGuestPhones: z
      .array(z.object({ id, name, phone: z.string().min(1) }).strict())
      .default([]),
    boatLengths: z
      .array(
        z.object({ id, name, fromFt: z.number().int(), toFt: z.number().int().positive() }).strict()
      )
      .default([]),
  })
  .strict();
type List = z.infer<typeof listSchema>;

/** `path` is `dir` or under it (a file named "..list.json" in it too). */
function isInside(dir: string, path: string): boolean {
  const rel = relative(dir, path);
  return !(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel));
}

/** `dir` is in a git checkout: git finds a top level from there. */
function inGitCheckout(dir: string): boolean {
  try {
    execFileSync("git", ["-C", dir, "rev-parse", "--show-toplevel"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function readCli(argv: string[]): { list: List; apply: boolean; url: URL } {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      list: { type: "string" },
      apply: { type: "boolean", default: false },
    },
    allowPositionals: true,
  });
  if (positionals.length > 0) throw new Refusal(`Unexpected arguments: ${positionals.join(" ")}`);
  if (!values.list) {
    throw new Refusal("Pass the list: clear-trial-test-data.ts --list <path> [--apply].");
  }
  // The repo is public: the list (real people's addresses) stays out of it, and out of any
  // other checkout (another worktree of it) too.
  const path = realpathSync(resolve(values.list));
  const repo = realpathSync(resolve(__dirname, "../.."));
  if (isInside(repo, path) || inGitCheckout(dirname(path))) {
    throw new Refusal(
      "Keep the list outside the repo: it names real people, and the repo is public."
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Refusal("The list isn't readable JSON.");
  }
  const parsed = listSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Refusal(`The list isn't in the expected shape: ${parsed.error.issues[0]?.message}`);
  }
  const ids = Object.values(parsed.data).flatMap((rows: { id: string }[]) => rows.map((r) => r.id));
  if (new Set(ids).size !== ids.length) throw new Refusal("The list names one row twice.");

  const url = directUrl("DATABASE_URL");
  if (!process.env.PROD_DATABASE_URL) {
    throw new Refusal("PROD_DATABASE_URL is not set, so the prod host can't be ruled out.");
  }
  if (sameEndpoint(url.hostname, directUrl("PROD_DATABASE_URL").hostname)) {
    throw new Refusal("DATABASE_URL points at the prod host. This script is for the trial only.");
  }
  return { list: parsed.data, apply: values.apply, url };
}

// ---------------------------------------------------------------------------
// History, the app's rules (see the top)
// ---------------------------------------------------------------------------

/** One kind of history with how many rows; any count above 0 keeps the row. */
type Counts = Record<string, number>;

/** The types that only record a login's own access or details (login-history.reads.ts). */
const OWN_ACCESS_TYPES = [
  EVENT_TYPES.ROLES_CHANGED,
  EVENT_TYPES.USER_DEACTIVATED,
  EVENT_TYPES.USER_REACTIVATED,
  EVENT_TYPES.LOGIN_DETAILS_CHANGED,
];

/**
 * loginHasNoRecords, clause by clause ($1 the login, $2 its guest record
 * deleted with it, or null), plus what this script doesn't handle: an owner's
 * team, a broker record.
 */
const LOGIN_HISTORY_SQL = `
  SELECT
    (SELECT count(*) FROM customer c JOIN trip t ON t.customer_id = c.id WHERE c.user_id = $1)::int AS "trips as guest",
    (SELECT count(*) FROM customer c JOIN inquiry i ON i.customer_id = c.id WHERE c.user_id = $1)::int AS "leads as guest",
    (SELECT count(*) FROM trip WHERE staff_user_id = $1)::int AS "trips assigned",
    (SELECT count(*) FROM inquiry WHERE staff_user_id = $1)::int AS "leads assigned",
    (SELECT count(*) FROM trip_boat WHERE captain_user_id = $1)::int AS "captained",
    (SELECT count(*) FROM trip_boat_crew WHERE user_id = $1)::int AS "crewed",
    (SELECT count(*) FROM payment WHERE recorded_by_user_id = $1)::int AS "payments recorded",
    (SELECT count(*) FROM broker b JOIN commission m ON m.broker_id = b.id WHERE b.user_id = $1)::int AS "broker commissions",
    (SELECT count(*) FROM broker b JOIN customer k ON k.broker_id = b.id WHERE b.user_id = $1)::int AS "broker clients",
    (SELECT count(*) FROM event e
      WHERE (e.actor_user_id = $1 AND NOT (
               $2::uuid IS NOT NULL AND e.customer_id = $2::uuid
               AND num_nonnulls(e.trip_id, e.trip_boat_id, e.inquiry_id, e.owner_account_id, e.boat_id) = 0))
         OR (e.subject_user_id = $1 AND NOT (
               (e.type = ANY($3::text[])
                AND num_nonnulls(e.trip_id, e.trip_boat_id, e.inquiry_id, e.customer_id, e.owner_account_id, e.boat_id) = 0)
               OR (e.type = $4
                AND num_nonnulls(e.trip_id, e.trip_boat_id, e.inquiry_id, e.customer_id, e.owner_account_id, e.boat_id) = 0
                AND e.data->>'brokerId' IN (SELECT b.id::text FROM broker b WHERE b.user_id = $1))
               OR ($2::uuid IS NOT NULL AND e.customer_id = $2::uuid
                AND num_nonnulls(e.trip_id, e.trip_boat_id, e.inquiry_id, e.owner_account_id, e.boat_id) = 0)))
    )::int AS "events",
    (SELECT count(*) FROM owner_account_member om JOIN owner_account oa ON oa.id = om.owner_account_id
      WHERE om.user_id = $1 AND NOT oa.is_house)::int AS "owner teams",
    (SELECT count(*) FROM broker WHERE user_id = $1)::int AS "broker record",
    (SELECT count(*) FROM customer WHERE user_id = $1 AND id IS DISTINCT FROM $2::uuid)::int AS "unlisted guest record"`;

/** guestHistory, clause by clause ($1 the guest record), stricter about the mailing list, and a broker's client. */
const GUEST_HISTORY_SQL = `
  SELECT
    (SELECT count(*) FROM trip WHERE customer_id = c.id)::int AS "trips",
    (SELECT count(*) FROM inquiry WHERE customer_id = c.id)::int AS "leads",
    (SELECT count(*) FROM message WHERE customer_id = c.id)::int AS "messages",
    num_nonnulls(c.marketing_consent_at, c.marketing_unsubscribed_at, c.sms_consent_at,
      c.sms_opted_out_at, c.resend_contact_id)::int AS "on the list",
    (SELECT count(*) FROM owner_account_member om JOIN owner_account oa ON oa.id = om.owner_account_id
      WHERE om.user_id = c.user_id AND NOT oa.is_house)::int AS "owner teams",
    (c.broker_id IS NOT NULL)::int AS "a broker's client"
  FROM customer c WHERE c.id = $1`;

/** A boat ($1): what's on it. */
const BOAT_HISTORY_SQL = `
  SELECT
    (SELECT count(*) FROM trip_boat WHERE boat_id = $1)::int AS "trips",
    (SELECT count(*) FROM inquiry WHERE boat_id = $1)::int AS "leads",
    (SELECT count(*) FROM event WHERE boat_id = $1)::int AS "events"`;

/** An owner ($1; $2 the listed boats): as deleteOwnerAccount, and its team. */
const OWNER_HISTORY_SQL = `
  SELECT
    (SELECT count(*) FROM owner_account WHERE id = $1 AND is_house)::int AS "KOS's own",
    (SELECT count(*) FROM boat WHERE owner_account_id = $1 AND NOT (id = ANY($2::uuid[])))::int AS "unlisted boats",
    (SELECT count(*) FROM trip_boat WHERE owner_account_id = $1)::int AS "trips",
    (SELECT count(*) FROM owner_payout WHERE owner_account_id = $1)::int AS "payouts",
    (SELECT count(*) FROM owner_account_member WHERE owner_account_id = $1)::int AS "team"`;

/** What goes with the deleted rows (cascades), to print. */
const CASCADES_SQL = `
  SELECT
    (SELECT count(*) FROM session WHERE user_id = ANY($1::uuid[]))::int AS "sessions",
    (SELECT count(*) FROM account WHERE user_id = ANY($1::uuid[]))::int AS "sign-in methods",
    (SELECT count(*) FROM captain_profile WHERE user_id = ANY($1::uuid[]))::int AS "captain profiles",
    (SELECT count(*) FROM crew_profile WHERE user_id = ANY($1::uuid[]))::int AS "crew profiles",
    (SELECT count(*) FROM event WHERE subject_user_id = ANY($1::uuid[]) OR customer_id = ANY($2::uuid[])
      OR boat_id = ANY($3::uuid[]) OR owner_account_id = ANY($4::uuid[]))::int AS "events",
    (SELECT count(*) FROM busy_time WHERE boat_id = ANY($3::uuid[]))::int AS "busy times",
    (SELECT count(*) FROM boat_rate WHERE boat_id = ANY($3::uuid[]))::int AS "boat rates",
    (SELECT count(*) FROM owner_account_invite WHERE owner_account_id = ANY($4::uuid[]))::int AS "owner invites"`;

const TOTALS_SQL = `
  SELECT
    (SELECT count(*) FROM "user")::int AS "logins",
    (SELECT count(*) FROM customer)::int AS "guest records",
    (SELECT count(*) FROM broker WHERE is_active)::int AS "active broker records",
    (SELECT count(*) FROM boat)::int AS "boats",
    (SELECT count(*) FROM owner_account)::int AS "owners",
    (SELECT count(*) FROM session)::int AS "sessions",
    (SELECT count(*) FROM event)::int AS "events",
    (SELECT count(*) FROM trip)::int AS "trips"`;

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

/** What the run found: lines to print, and why it must stop. */
interface Report {
  lines: string[];
  mismatches: string[];
  blocked: string[];
}

const said = (counts: Counts) =>
  Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([what, n]) => `${what} ${n}`)
    .join(", ");

async function one<T>(client: Client, text: string, values: unknown[]): Promise<T> {
  const { rows } = await client.query(text, values);
  return rows[0] as T;
}

/** Locks and fetches the listed rows of one table, by id. */
async function lockRows<T extends { id: string }>(
  client: Client,
  table: string,
  columns: string,
  ids: string[]
): Promise<Map<string, T>> {
  if (ids.length === 0) return new Map();
  const { rows } = await client.query<T>(
    `SELECT id::text AS id, ${columns} FROM ${table} WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
    [ids]
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/** Checks a row holds what the list says; records a mismatch, or a missing row as already done. */
function crossCheck(
  report: Report,
  what: string,
  listed: { id: string; name: string },
  row: Record<string, unknown> | undefined,
  expected: Record<string, unknown>
): boolean {
  if (!row) {
    report.lines.push(`  ${what} ${listed.id}: not here (already gone)`);
    return false;
  }
  for (const [key, want] of Object.entries(expected)) {
    const have = row[key];
    const same =
      typeof want === "string" && typeof have === "string"
        ? key === "email"
          ? want.toLowerCase() === have.toLowerCase()
          : want === have
        : want === have;
    if (!same) report.mismatches.push(`${what} ${listed.id}: ${key} isn't what the list says`);
  }
  return true;
}

async function run(client: Client, list: List): Promise<Report & { done: number }> {
  const report: Report = { lines: [], mismatches: [], blocked: [] };
  let done = 0;
  const historyOf = (what: string, rowId: string, counts: Counts, accept: string[] = []) => {
    const kept = Object.fromEntries(Object.entries(counts).filter(([k]) => !accept.includes(k)));
    const letGo = Object.fromEntries(Object.entries(counts).filter(([k]) => accept.includes(k)));
    const words = said(kept);
    report.lines.push(`    history: ${words || "none"}`);
    if (said(letGo)) report.lines.push(`    let go by the list: ${said(letGo)}`);
    if (words) report.blocked.push(`${what} ${rowId}: ${words}`);
  };

  // Boats.
  report.lines.push("Boats");
  const boats = await lockRows<{ id: string; name: string }>(
    client,
    "boat",
    "name",
    list.boats.map((b) => b.id)
  );
  const boatIds: string[] = [];
  for (const b of list.boats) {
    if (!crossCheck(report, "boat", b, boats.get(b.id), { name: b.name })) continue;
    report.lines.push(`  boat ${b.id}`);
    historyOf("boat", b.id, await one<Counts>(client, BOAT_HISTORY_SQL, [b.id]));
    boatIds.push(b.id);
  }

  // Owners, after their boats.
  report.lines.push("Owners");
  const owners = await lockRows<{ id: string; name: string }>(
    client,
    "owner_account",
    "name",
    list.owners.map((o) => o.id)
  );
  const ownerIds: string[] = [];
  for (const o of list.owners) {
    if (!crossCheck(report, "owner", o, owners.get(o.id), { name: o.name })) continue;
    report.lines.push(`  owner ${o.id}`);
    historyOf("owner", o.id, await one<Counts>(client, OWNER_HISTORY_SQL, [o.id, boatIds]));
    ownerIds.push(o.id);
  }

  // Guest records, each with the login the list says it has.
  report.lines.push("Guest records");
  const guests = await lockRows<{
    id: string;
    name: string;
    email: string | null;
    userId: string | null;
  }>(
    client,
    "customer",
    `name, email, user_id::text AS "userId"`,
    list.guests.map((g) => g.id)
  );
  const guestIds: string[] = [];
  for (const g of list.guests) {
    const row = guests.get(g.id);
    if (
      !crossCheck(report, "guest record", g, row, {
        name: g.name,
        email: g.email,
        userId: g.userId,
      })
    ) {
      continue;
    }
    report.lines.push(`  guest record ${g.id}${g.userId ? ` (login ${g.userId})` : ""}`);
    historyOf("guest record", g.id, await one<Counts>(client, GUEST_HISTORY_SQL, [g.id]), g.accept);
    guestIds.push(g.id);
  }
  const guestOfLogin = new Map(list.guests.flatMap((g) => (g.userId ? [[g.userId, g.id]] : [])));

  // Logins, after their guest records.
  report.lines.push("Logins");
  const logins = await lockRows<{ id: string; name: string; email: string }>(
    client,
    `"user"`,
    "name, email",
    list.logins.map((l) => l.id)
  );
  const loginIds: string[] = [];
  for (const l of list.logins) {
    if (!crossCheck(report, "login", l, logins.get(l.id), { name: l.name, email: l.email }))
      continue;
    report.lines.push(`  login ${l.id}`);
    const apart = guestOfLogin.get(l.id) ?? null;
    historyOf(
      "login",
      l.id,
      await one<Counts>(client, LOGIN_HISTORY_SQL, [
        l.id,
        apart,
        OWN_ACCESS_TYPES,
        EVENT_TYPES.BROKER_CHANGED,
      ])
    );
    loginIds.push(l.id);
  }
  // A guest record whose login is listed must be deleted with it, and the other way round.
  for (const g of list.guests) {
    if (g.userId && !list.logins.some((l) => l.id === g.userId)) {
      report.mismatches.push(`guest record ${g.id}: its login isn't on the list`);
    }
  }

  // Broker records to retire (their commissions stay).
  report.lines.push("Broker records to retire");
  const retire = await lockRows<{
    id: string;
    name: string;
    userId: string | null;
    isActive: boolean;
  }>(
    client,
    "broker",
    `name, user_id::text AS "userId", is_active AS "isActive"`,
    list.retireBrokers.map((b) => b.id)
  );
  const retireIds: string[] = [];
  for (const b of list.retireBrokers) {
    const row = retire.get(b.id);
    if (!crossCheck(report, "broker record", b, row, { name: b.name, userId: b.userId })) continue;
    if (!row!.isActive) {
      report.lines.push(`  broker record ${b.id}: already inactive`);
      continue;
    }
    report.lines.push(`  broker record ${b.id}: set inactive`);
    retireIds.push(b.id);
  }

  // Fixes: each row holds the value the list expects, or the new one already.
  report.lines.push("Fixes");
  const loginPhones = await lockRows<{ id: string; name: string; phone: string | null }>(
    client,
    `"user"`,
    `name, phone_number AS phone`,
    list.clearLoginPhones.map((f) => f.id)
  );
  const loginPhoneIds: string[] = [];
  for (const f of list.clearLoginPhones) {
    const row = loginPhones.get(f.id);
    if (!crossCheck(report, "login", f, row, { name: f.name })) continue;
    if (row!.phone === null) report.lines.push(`  login ${f.id}: phone already clear`);
    else if (row!.phone !== f.phone)
      report.mismatches.push(`login ${f.id}: phone isn't what the list says`);
    else {
      report.lines.push(`  login ${f.id}: clear the placeholder phone`);
      loginPhoneIds.push(f.id);
    }
  }
  const guestPhones = await lockRows<{ id: string; name: string; phone: string | null }>(
    client,
    "customer",
    "name, phone",
    list.clearGuestPhones.map((f) => f.id)
  );
  const guestPhoneIds: string[] = [];
  for (const f of list.clearGuestPhones) {
    const row = guestPhones.get(f.id);
    if (!crossCheck(report, "guest record", f, row, { name: f.name })) continue;
    if (row!.phone === null) report.lines.push(`  guest record ${f.id}: phone already clear`);
    else if (row!.phone !== f.phone) {
      report.mismatches.push(`guest record ${f.id}: phone isn't what the list says`);
    } else {
      report.lines.push(`  guest record ${f.id}: clear the placeholder phone`);
      guestPhoneIds.push(f.id);
    }
  }
  const lengths = await lockRows<{ id: string; name: string; lengthFt: number | null }>(
    client,
    "boat",
    `name, length_ft AS "lengthFt"`,
    list.boatLengths.map((f) => f.id)
  );
  const lengthFixes: { id: string; toFt: number }[] = [];
  for (const f of list.boatLengths) {
    const row = lengths.get(f.id);
    if (!crossCheck(report, "boat", f, row, { name: f.name })) continue;
    if (row!.lengthFt === f.toFt) report.lines.push(`  boat ${f.id}: length already ${f.toFt} ft`);
    else if (row!.lengthFt !== f.fromFt) {
      report.mismatches.push(`boat ${f.id}: length isn't what the list says`);
    } else {
      report.lines.push(`  boat ${f.id}: length ${f.fromFt} ft to ${f.toFt} ft`);
      lengthFixes.push({ id: f.id, toFt: f.toFt });
    }
  }

  if (report.mismatches.length > 0 || report.blocked.length > 0) return { ...report, done };

  const cascades = await one<Counts>(client, CASCADES_SQL, [loginIds, guestIds, boatIds, ownerIds]);
  report.lines.push(`Goes with them: ${said(cascades) || "nothing else"}`);

  // In order: boats, owners, guest records, logins, then the broker records and fixes.
  const deleted = async (table: string, ids: string[]) => {
    if (ids.length === 0) return;
    const { rowCount } = await client.query(`DELETE FROM ${table} WHERE id = ANY($1::uuid[])`, [
      ids,
    ]);
    if (rowCount !== ids.length) throw new Error(`${table}: deleted ${rowCount} of ${ids.length}`);
    done += ids.length;
  };
  await deleted("boat", boatIds);
  await deleted("owner_account", ownerIds);
  await deleted("customer", guestIds);
  // The login's own rows (sessions, sign-in methods) cascade, as the app's delete does (logins.writes.ts).
  await deleted(`"user"`, loginIds);
  if (retireIds.length > 0) {
    await client.query(
      `UPDATE broker SET is_active = false, updated_at = now() WHERE id = ANY($1::uuid[]) AND is_active`,
      [retireIds]
    );
    done += retireIds.length;
  }
  if (loginPhoneIds.length > 0) {
    await client.query(
      `UPDATE "user" SET phone_number = NULL, phone_verified = false, updated_at = now() WHERE id = ANY($1::uuid[])`,
      [loginPhoneIds]
    );
    done += loginPhoneIds.length;
  }
  if (guestPhoneIds.length > 0) {
    await client.query(
      `UPDATE customer SET phone = NULL, updated_at = now() WHERE id = ANY($1::uuid[])`,
      [guestPhoneIds]
    );
    done += guestPhoneIds.length;
  }
  for (const f of lengthFixes) {
    await client.query(`UPDATE boat SET length_ft = $2, updated_at = now() WHERE id = $1`, [
      f.id,
      f.toFt,
    ]);
    done += 1;
  }
  return { ...report, done };
}

async function main() {
  const { list, apply, url } = readCli(process.argv.slice(2));
  console.log(
    `${apply ? "Clearing" : "Dry run: clearing"} the listed test data on ${url.hostname}`
  );

  const client = new Client(clientConfig(url));
  await client.connect();
  try {
    await client.query("BEGIN");
    const before = await one<Counts>(client, TOTALS_SQL, []);
    const result = await run(client, list);
    for (const line of result.lines) console.log(line);
    if (result.mismatches.length > 0 || result.blocked.length > 0) {
      for (const m of result.mismatches) console.log(`Doesn't match: ${m}`);
      for (const b of result.blocked) console.log(`Has history: ${b}`);
      throw new Refusal("Nothing was changed.");
    }
    const after = await one<Counts>(client, TOTALS_SQL, []);
    console.log("Totals, before and after:");
    for (const key of Object.keys(before)) console.log(`  ${key}: ${before[key]} to ${after[key]}`);
    if (result.done === 0) {
      await client.query("ROLLBACK");
      console.log("Nothing to do: every listed row is gone or already changed.");
      return;
    }
    if (!apply) {
      await client.query("ROLLBACK");
      console.log(
        `Dry run: ${result.done} changes rolled back. Run again with --apply to make them.`
      );
      return;
    }
    await client.query("COMMIT");
    console.log(`Done: ${result.done} changes made.`);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  if (error instanceof Refusal) console.error(`Refused: ${error.message}`);
  else console.error(error instanceof Error ? `Failed: ${error.message}` : error);
  process.exitCode = 1;
});
