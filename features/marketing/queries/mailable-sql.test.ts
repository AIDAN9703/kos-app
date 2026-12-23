import { eq } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { customers } from "@/database/schema";
import { isListOnly } from "@/features/customers/domain/list-only";
import { isListOnlyCustomer, listOnlySql } from "@/features/customers/queries/list-only.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { addressOf, factsOf, RESEND_STATES, RULE_CASES } from "@/test/marketing-rule.cases";
import { memoryDb, type MemoryDb } from "@/test/sqlite-pg";
import { AUDIENCE_ALL } from "../domain/lists";
import {
  hasUnsubscribed,
  NEWS_FORM_CONSENT_SOURCE,
  PROFILE_CONSENT_SOURCE,
  resendAction,
  whyNotMailed,
} from "../domain/mailable";
import {
  audienceSize,
  audienceSizes,
  contactsForExport,
  contactSummary,
  leftOutByEmail,
  listContacts,
  marketingStanding,
  pendingCount,
  pendingForResend,
  syncedSubscribersByEmail,
} from "./contacts.reads";
import {
  mailableSql,
  onListSql,
  optedOutSql,
  resendActionSql,
  whyNotMailedSql,
} from "./mailable-sql";

/**
 * The rule's SQL against the rule's function: every case is a real row, read
 * by the real queries, on an in-memory database (test/sqlite-pg.ts).
 * test/db/marketing-rule.test.ts does the same on Postgres.
 */

const TABLES = `
  CREATE TABLE customer (id text primary key, name text, email text, phone text, user_id text, broker_id text,
    source text, marketing_consent_at text, marketing_consent_source text, marketing_unsubscribed_at text,
    resend_contact_id text, resend_synced_at text, created_at text, updated_at text);
  CREATE TABLE "user" (id text primary key, email text, role text, banned integer);
  CREATE TABLE broker (id text primary key, user_id text, email text, is_active integer);
  CREATE TABLE owner_account (id text primary key, contact_email text, is_house integer);
  CREATE TABLE owner_account_member (owner_account_id text, user_id text, role text);
  CREATE TABLE trip (id text, customer_id text, hidden_until_paid integer);
  CREATE TABLE inquiry (id text, customer_id text);
  CREATE TABLE event (id text, customer_id text, type text, data text, "before" text, created_at text);
`;

const LIST = "import:Boat show";
const NOW = "2026-12-01T00:00:00.000Z";

/** Every case as rows: customer "c-0" is RULE_CASES[0], and so on. */
function seed(db: MemoryDb, over: Record<string, unknown> = {}): void {
  db.insert("owner_account", { id: "house", contact_email: "house@example.com", is_house: true });
  db.insert("owner_account", { id: "owner", contact_email: null, is_house: false });
  RULE_CASES.forEach((c, i) => {
    const facts = factsOf(c, `-${i}`);
    const email = facts.email;
    const { login, brokerRecord } = c;
    if (login) {
      // The linked login is found by its id alone; the other one only by its address, however typed.
      const loginEmail = login.by === "link" ? `login-${i}@example.com` : email?.toUpperCase();
      db.insert("user", {
        id: `u-${i}`,
        email: loginEmail,
        role: login.roles ?? null,
        banned: login.banned ?? null,
      });
      if (login.owns) {
        const house = login.owns === "HOUSE";
        db.insert("owner_account_member", {
          owner_account_id: house ? "house" : "owner",
          user_id: `u-${i}`,
          role: house ? "OWNER" : login.owns,
        });
      }
    }
    if (brokerRecord) {
      db.insert("broker", {
        id: `b-${i}`,
        user_id: brokerRecord.by === "link" ? `u-${i}` : null,
        email: brokerRecord.by === "address" ? ` ${email?.toUpperCase()} ` : null,
        is_active: !brokerRecord.retired,
      });
    }
    if (c.ownerContact) {
      db.insert("owner_account", { id: `o-${i}`, contact_email: email, is_house: false });
    }
    db.insert("customer", {
      id: `c-${i}`,
      name: c.name,
      email,
      user_id: login?.by === "link" ? `u-${i}` : null,
      broker_id: facts.brokerId,
      source: i % 2 === 0 ? LIST : "booking",
      marketing_consent_at: facts.marketingConsentAt,
      marketing_consent_source: facts.marketingConsentSource,
      marketing_unsubscribed_at: facts.marketingUnsubscribedAt,
      resend_synced_at: null,
      created_at: NOW,
      updated_at: NOW,
      ...over,
    });
  });
}

const rows = RULE_CASES.map((c, i) => ({
  id: `c-${i}`,
  name: c.name,
  email: addressOf(c, `-${i}`),
  source: i % 2 === 0 ? LIST : "booking",
  live: whyNotMailed(factsOf(c, `-${i}`)),
  test: whyNotMailed(factsOf(c, `-${i}`), { testAddressesOnly: true }),
  facts: factsOf(c, `-${i}`),
}));
const ids = (list: { id: string }[]) => list.map((r) => r.id).sort();
const mailed = (key: "live" | "test") => rows.filter((r) => r[key] === null);
const out = (key: "live" | "test") => rows.filter((r) => r[key] === "UNSUBSCRIBED");

const available = memoryDb(TABLES) !== null;
const fresh = (over?: Record<string, unknown>): MemoryDb => {
  const db = memoryDb(TABLES)!;
  seed(db, over);
  return db;
};

describe.skipIf(!available)("the rule in SQL", () => {
  it("gives the function's answer for every case, on and off the live site", async () => {
    const { q } = fresh();
    for (const testAddressesOnly of [false, true]) {
      const answers = await q
        .select({
          id: customers.id,
          why: whyNotMailedSql({ testAddressesOnly }),
          mailable: mailableSql({ testAddressesOnly }),
          onList: onListSql({ testAddressesOnly }),
          optedOut: optedOutSql({ testAddressesOnly }),
        })
        .from(customers);
      expect(answers).toHaveLength(rows.length);
      for (const a of answers) {
        const row = rows.find((r) => r.id === a.id)!;
        const expected = testAddressesOnly ? row.test : row.live;
        expect(a.why, row.name).toBe(expected);
        expect(Boolean(a.mailable), row.name).toBe(expected === null);
        expect(Boolean(a.optedOut), row.name).toBe(expected === "UNSUBSCRIBED");
        expect(Boolean(a.onList), row.name).toBe(expected === null || expected === "UNSUBSCRIBED");
      }
    }
  });

  it("tells Resend what the function says, whatever Resend has of them", async () => {
    for (const { resendContactId, waiting } of RESEND_STATES) {
      const resendSyncedAt = waiting ? null : new Date(NOW);
      const { q } = fresh({
        resend_contact_id: resendContactId,
        resend_synced_at: resendSyncedAt,
      });
      for (const testAddressesOnly of [false, true]) {
        const answers = await q
          .select({ id: customers.id, action: resendActionSql({ testAddressesOnly }) })
          .from(customers);
        for (const a of answers) {
          const row = rows.find((r) => r.id === a.id)!;
          expect(
            a.action,
            `${row.name}, ${resendContactId}, ${waiting}, ${testAddressesOnly}`
          ).toBe(
            resendAction({ ...row.facts, resendContactId, resendSyncedAt }, { testAddressesOnly })
          );
        }
      }
    }
  });

  it("gives one customer's standing, and null for nobody", async () => {
    const { q } = fresh();
    for (const row of rows) {
      const standing = await marketingStanding(q, row.id);
      expect(standing?.whyNot, row.name).toBe(row.live);
      expect(Boolean(standing?.worksWithKos), row.name).toBe(row.facts.worksWithKos);
    }
    expect(await marketingStanding(q, "nobody")).toBeNull();
  });

  it("names the customer's columns in full, under the alias a query gives them", () => {
    const { sql } = new PgDialect().sqlToQuery(whyNotMailedSql({ alias: "c" }));
    expect(sql).toContain('"c"."email"');
    expect(sql).toContain('"c"."user_id"');
    expect(sql).not.toContain('"customer"');
  });
});

describe.skipIf(!available)("the list, the counts and the sync", () => {
  it("lists who gets it and who opted out, and nobody the rule leaves out", async () => {
    const { q } = fresh();
    const page = { page: 1, pageSize: 200, testAddressesOnly: false };
    const all = await listContacts(q, page);
    expect(all.total).toBe(mailed("live").length + out("live").length);
    expect(ids(all.rows)).toEqual(ids([...mailed("live"), ...out("live")]));
    for (const r of all.rows) {
      const facts = rows.find((x) => x.id === r.id)!.facts;
      expect(r.status, r.name).toBe(hasUnsubscribed(facts) ? "UNSUBSCRIBED" : "SUBSCRIBED");
    }
    const subscribed = await listContacts(q, { ...page, filter: "subscribed" });
    expect(ids(subscribed.rows)).toEqual(ids(mailed("live")));
    const unsubscribed = await listContacts(q, { ...page, filter: "unsubscribed" });
    expect(ids(unsubscribed.rows)).toEqual(ids(out("live")));
    const search = await listContacts(q, { ...page, text: "QUICK", source: LIST });
    expect(search.rows.every((r) => r.name.includes("quick"))).toBe(true);
  });

  it("downloads what the page shows, one more than the most it takes", async () => {
    const { q } = fresh();
    const f = { filter: "subscribed" as const, testAddressesOnly: false };
    expect(ids(await contactsForExport(q, { ...f, max: 500 }))).toEqual(ids(mailed("live")));
    expect(await contactsForExport(q, { ...f, max: 3 })).toHaveLength(4);
  });

  it("counts the same people everywhere", async () => {
    const { q } = fresh();
    const summary = await contactSummary(q, false);
    const on = (list: string, from: typeof rows) => from.filter((r) => r.source === list).length;
    expect(summary).toMatchObject({
      total: mailed("live").length + out("live").length,
      subscribed: mailed("live").length,
      unsubscribed: out("live").length,
      pending: mailed("live").length + out("live").length,
    });
    expect(summary.allLists.find((l) => l.source === LIST)).toEqual({
      source: LIST,
      subscribed: on(LIST, mailed("live")),
      unsubscribed: on(LIST, out("live")),
    });
    for (const [key, testAddressesOnly] of [
      ["live", false],
      ["test", true],
    ] as const) {
      const people = mailed(key);
      expect(await audienceSize(q, AUDIENCE_ALL, testAddressesOnly)).toBe(people.length);
      expect(await audienceSize(q, LIST, testAddressesOnly)).toBe(on(LIST, people));
      const sizes = await audienceSizes(q, testAddressesOnly);
      expect(sizes.all).toBe(people.length);
      expect(sizes.lists.find((l) => l.source === LIST)?.subscribed ?? 0).toBe(on(LIST, people));
      expect(await pendingCount(q, testAddressesOnly)).toBe(people.length + out(key).length);
      expect(await pendingCount(q, testAddressesOnly, { removalsOnly: true })).toBe(
        out(key).length
      );
    }
  });

  it("keeps a list where everyone opted out in the filter, not among the audiences", async () => {
    const db = memoryDb(TABLES)!;
    db.insert("customer", {
      id: "x",
      name: "Robin",
      email: "robin@example.com",
      source: "import:Do not email",
      marketing_unsubscribed_at: NOW,
      created_at: NOW,
      updated_at: NOW,
    });
    const summary = await contactSummary(db.q, false);
    expect(summary.lists).toEqual([]);
    expect(summary.allLists).toEqual([
      { source: "import:Do not email", subscribed: 0, unsubscribed: 1 },
    ]);
  });

  it("sends Resend who gets it and who unsubscribed, never someone it doesn't have", async () => {
    const { q } = fresh();
    for (const [key, testAddressesOnly] of [
      ["live", false],
      ["test", true],
    ] as const) {
      const waiting = await pendingForResend(q, { limit: 500, testAddressesOnly });
      const comingOff = waiting.filter((r) => r.action === "UNSUBSCRIBE");
      expect(ids(comingOff)).toEqual(ids(out(key)));
      expect(ids(waiting.filter((r) => r.action === "SUBSCRIBE"))).toEqual(ids(mailed(key)));
      expect(waiting).toHaveLength(out(key).length + mailed(key).length);
      // The ones coming off go first.
      expect(waiting.slice(0, comingOff.length)).toEqual(comingOff);
    }
    const [first, ...rest] = await pendingForResend(q, { limit: 500, testAddressesOnly: false });
    const next = await pendingForResend(q, {
      limit: 500,
      testAddressesOnly: false,
      skipIds: [first.id],
    });
    expect(ids(next)).toEqual(ids(rest));
  });

  it("takes everyone the rule leaves out off Resend's lists, and a campaign waits for them", async () => {
    // All of them synced long ago: a role or a broker given since doesn't touch the customer.
    const { q } = fresh({ resend_contact_id: "rc", resend_synced_at: NOW });
    const left = rows.filter((r) => r.live !== null && !hasUnsubscribed(r.facts));
    const waiting = await pendingForResend(q, { limit: 500, testAddressesOnly: false });
    expect(ids(waiting)).toEqual(ids(left));
    expect(new Set(waiting.map((r) => r.action))).toEqual(new Set(["TAKE_OUT"]));
    expect(waiting.map((r) => r.name)).toEqual(
      expect.arrayContaining([
        "a broker's own client",
        "a deactivated login",
        "a captain the old site had as agreed",
        "nobody to write to",
      ])
    );
    expect(await pendingCount(q, false, { removalsOnly: true })).toBe(left.length);
    // Off the live site those contacts may be real people's.
    expect(await pendingCount(q, true)).toBe(0);
  });

  it("still passes on an unsubscribe when the address was cleared before the sync", async () => {
    const { q } = fresh({ resend_contact_id: "rc" });
    const waiting = await pendingForResend(q, { limit: 500, testAddressesOnly: false });
    const cleared = waiting.find((r) => r.name === "unsubscribed, then their address was cleared");
    expect(cleared).toMatchObject({ action: "UNSUBSCRIBE", email: null, resendContactId: "rc" });
    // Once Resend knows, nothing waits.
    const done = fresh({ resend_contact_id: "rc", resend_synced_at: NOW });
    const after = await pendingForResend(done.q, { limit: 500, testAddressesOnly: false });
    expect(after.map((r) => r.name)).not.toContain(cleared!.name);
  });

  it("lets Resend's copy of an unsubscribe be lifted only after a newer yes of their own, and once", async () => {
    const db = fresh();
    const { q } = db;
    const named = (name: string) => rows.find((r) => r.name === name)!;
    const lifted = named("a guest with an old yes");
    const event = (
      id: string,
      customerId: string,
      type: string,
      at: string,
      source: string = PROFILE_CONSENT_SOURCE
    ) =>
      db.insert("event", {
        id,
        customer_id: customerId,
        type,
        data: JSON.stringify({ kind: "MARKETING_EMAIL", given: "true", source }),
        before: JSON.stringify({ marketingUnsubscribedAt: NOW }),
        created_at: at,
      });
    const said = async () =>
      (await pendingForResend(q, { limit: 500, testAddressesOnly: false }))
        .filter((r) => Boolean(r.reconsented))
        .map((r) => r.name)
        .sort();
    const { CONSENT_CHANGED, MARKETING_RESUBSCRIBED } = EVENT_TYPES;
    // A newer yes that came from the news form or a booking lifts nothing: "said yes again after
    // unsubscribing" has one on their row, and this guest one in their history.
    const owner = named("an owner who switched News on again after unsubscribing");
    event("e-0", lifted.id, CONSENT_CHANGED, "2026-06-19T00:00:00.000Z", NEWS_FORM_CONSENT_SOURCE);
    event("e-1", lifted.id, CONSENT_CHANGED, "2026-06-19T00:00:00.000Z", "booking_form");
    expect(await said()).toEqual([owner.name]);
    event("e-2", lifted.id, CONSENT_CHANGED, "2026-06-20T00:00:00.000Z");
    expect(await said()).toEqual([lifted.name, owner.name].sort());

    // Resend heard of both yeses: what it shows as unsubscribed after that is a newer click.
    const after = "2026-06-21T00:00:00.000Z";
    event("e-3", lifted.id, MARKETING_RESUBSCRIBED, after);
    event("e-4", owner.id, MARKETING_RESUBSCRIBED, after);
    expect(await said()).toEqual([]);

    // A yes after that counts again.
    event("e-5", lifted.id, CONSENT_CHANGED, "2026-07-01T00:00:00.000Z");
    expect(await said()).toEqual([lifted.name]);
  });

  it("finds the new addresses the rule leaves out, before anyone is made of them", async () => {
    const { q } = fresh();
    const db = memoryDb(TABLES)!;
    db.insert("user", { id: "u-1", email: "Captain@KOS.test", role: "captain", banned: null });
    db.insert("user", { id: "u-2", email: "off@example.com", role: "customer", banned: true });
    db.insert("user", { id: "u-3", email: "robin@example.com", role: "customer", banned: null });
    db.insert("user", { id: "u-4", email: "known@example.com", role: "captain", banned: null });
    db.insert("customer", { id: "c", name: "K", email: "known@example.com", source: "booking" });
    const emails = [
      "captain@kos.test",
      "off@example.com",
      "robin@example.com",
      "known@example.com",
      "sam@example.com",
    ];
    // Someone already in KOS isn't counted here: they stay as they are.
    expect([...(await leftOutByEmail(db.q, emails))].sort()).toEqual([
      "captain@kos.test",
      "off@example.com",
    ]);
    expect((await leftOutByEmail(q, [])).size).toBe(0);
  });

  it("finds whose unsubscribe KOS missed: synced ones, and anyone the rule leaves out", async () => {
    const emails = rows.map((r) => r.email).filter((e): e is string => e !== null);
    const notOut = rows.filter((r) => r.email !== null && !hasUnsubscribed(r.facts));

    const synced = fresh({ resend_synced_at: NOW });
    expect(ids(await syncedSubscribersByEmail(synced.q, emails, false))).toEqual(ids(notOut));
    const tests = notOut.filter((r) => r.email!.endsWith("@resend.dev"));
    expect(ids(await syncedSubscribersByEmail(synced.q, emails, true))).toEqual(ids(tests));

    // Still waiting: the sync reads Resend first, but it never pushes the ones left out.
    const waiting = fresh();
    expect(ids(await syncedSubscribersByEmail(waiting.q, emails, false))).toEqual(
      ids(notOut.filter((r) => r.live !== null))
    );
    expect(await syncedSubscribersByEmail(waiting.q, [], false)).toEqual([]);
  });
});

describe.skipIf(!available)("list only in SQL", () => {
  it("gives isListOnly's answer for every mix", async () => {
    const db = memoryDb(TABLES)!;
    const people: { id: string; expected: boolean }[] = [];
    for (const source of ["import:Boat show", "news", "added", "account", "website:home"]) {
      for (let mix = 0; mix < 16; mix += 1) {
        const id = `${source}-${mix}`;
        const [hasLogin, hasTrip, hasLead, unpaid] = [1, 2, 4, 8].map((bit) => (mix & bit) > 0);
        db.insert("customer", {
          id,
          name: id,
          source,
          user_id: hasLogin ? `u-${id}` : null,
          created_at: NOW,
          updated_at: NOW,
        });
        if (hasTrip) db.insert("trip", { id, customer_id: id, hidden_until_paid: false });
        // A checkout nobody paid isn't a trip yet.
        if (unpaid) db.insert("trip", { id, customer_id: id, hidden_until_paid: true });
        if (hasLead) db.insert("inquiry", { id, customer_id: id });
        people.push({ id, expected: isListOnly({ source, hasLogin, hasTrip, hasLead }) });
      }
    }
    const answers = await db.q
      .select({ id: customers.id, listOnly: listOnlySql() })
      .from(customers);
    for (const p of people) {
      const answer = answers.find((a) => a.id === p.id);
      expect(Boolean(answer?.listOnly), p.id).toBe(p.expected);
    }
    expect(Boolean(await isListOnlyCustomer(db.q, "news-0"))).toBe(true);
    expect(Boolean(await isListOnlyCustomer(db.q, "news-1"))).toBe(false);
    expect(await isListOnlyCustomer(db.q, "nobody")).toBe(false);
    expect(
      await db.q.select({ id: customers.id }).from(customers).where(eq(customers.id, "nobody"))
    ).toEqual([]);
  });
});
