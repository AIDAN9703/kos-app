import { describe, expect, it } from "vitest";
import { memoryDb, type MemoryDb } from "@/test/sqlite-pg";
import type { PeopleFilter, PeoplePill } from "../domain/people";
import { listPeople } from "./people.reads";

/**
 * Who the Directory lists, asked of the real query on an in-memory database
 * (test/sqlite-pg.ts): nobody who is only an address on the mailing list, on
 * any pill or in any count, until they sign up, ask or book; and "Marketing
 * email OK" by the mailing list's own rule. test/db/people-list.test.ts reads
 * the same list on Postgres.
 */

const TABLES = `
  CREATE TABLE customer (id text primary key, name text, email text, phone text, company text, user_id text,
    broker_id text, source text, marketing_consent_at text, marketing_consent_source text,
    marketing_unsubscribed_at text, sms_consent_at text, sms_opted_out_at text, updated_at text);
  CREATE TABLE "user" (id text primary key, name text, first_name text, last_name text, email text,
    phone_number text, profile_image text, role text, banned integer, updated_at text);
  CREATE TABLE session (user_id text, updated_at text);
  CREATE TABLE broker (id text primary key, user_id text, name text, email text, phone text, is_active integer,
    is_team integer, updated_at text);
  CREATE TABLE commission (broker_id text, updated_at text);
  CREATE TABLE owner_account (id text primary key, name text, contact_email text, contact_phone text,
    is_house integer, updated_at text);
  CREATE TABLE owner_account_member (owner_account_id text, user_id text, role text);
  CREATE TABLE owner_payout (owner_account_id text, created_at text);
  CREATE TABLE trip_boat (owner_account_id text, updated_at text);
  CREATE TABLE trip (customer_id text, hidden_until_paid integer, updated_at text);
  CREATE TABLE inquiry (customer_id text, updated_at text);
`;

const NOW = "2026-12-01T00:00:00.000Z";

const available = memoryDb("CREATE TABLE t (x text)") !== null;

function open(): MemoryDb {
  const db = memoryDb(TABLES);
  if (!db) throw new Error("This Node carries no SQLite.");
  return db;
}

function customer(db: MemoryDb, id: string, over: Record<string, unknown> = {}): void {
  db.insert("customer", {
    id,
    name: id,
    email: `${id}@example.com`,
    source: "booking",
    updated_at: NOW,
    ...over,
  });
}

async function listed(
  db: MemoryDb,
  o: { pill?: PeoplePill; only?: PeopleFilter[]; text?: string; page?: number } = {}
): Promise<{ ids: string[]; total: number }> {
  const { rows, total } = await listPeople(db.q, {
    pill: o.pill ?? null,
    only: o.only ?? [],
    text: o.text,
    page: o.page ?? 1,
    pageSize: 50,
  });
  return { ids: rows.map((r) => r.id).sort(), total };
}

describe.skipIf(!available)("the Directory's list", () => {
  it("leaves out people who are only on the mailing list, whichever way they joined it", async () => {
    const db = open();
    customer(db, "guest");
    customer(db, "imported", { source: "import:Boat show" });
    customer(db, "joined", { source: "news" });
    customer(db, "typed-in", { source: "added" });

    const guestOnly = { ids: ["guest"], total: 1 };
    expect(await listed(db)).toEqual(guestOnly);
    expect(await listed(db, { pill: "guest" })).toEqual(guestOnly);
    expect(await listed(db, { text: "imported" })).toEqual({ ids: [], total: 0 });
    // Past the last page, the count comes from its own query.
    expect(await listed(db, { page: 2 })).toEqual({ ids: [], total: 1 });
  });

  it("lists them by themselves once they sign up, ask or book", async () => {
    const db = open();
    const source = "import:Boat show";
    customer(db, "asked", { source });
    db.insert("inquiry", { customer_id: "asked", updated_at: NOW });
    customer(db, "booked", { source });
    db.insert("trip", { customer_id: "booked", hidden_until_paid: false, updated_at: NOW });
    db.insert("user", {
      id: "login",
      email: "signed-up@example.com",
      role: "customer",
      updated_at: NOW,
    });
    customer(db, "signed-up", { source, user_id: "login" });
    // A checkout they never paid for isn't a trip yet.
    customer(db, "not-paid", { source });
    db.insert("trip", { customer_id: "not-paid", hidden_until_paid: true, updated_at: NOW });

    const guests = { ids: ["asked", "booked", "signed-up"], total: 3 };
    expect(await listed(db)).toEqual(guests);
    expect(await listed(db, { pill: "guest" })).toEqual(guests);
  });

  it("finds who gets marketing email by the mailing list's rule: no yes on record is needed", async () => {
    const db = open();
    customer(db, "robin");
    customer(db, "unsubscribed", {
      marketing_consent_at: "2026-01-01",
      marketing_unsubscribed_at: NOW,
    });
    customer(db, "no-email", { email: null });
    customer(db, "client", { broker_id: "b-1" });
    db.insert("user", { id: "cap", email: "cap@example.com", role: "captain", updated_at: NOW });
    customer(db, "captain", { user_id: "cap" });

    expect((await listed(db)).total).toBe(5);
    expect(await listed(db, { only: ["emailOk"] })).toEqual({ ids: ["robin"], total: 1 });
  });
});
