import { describe, expect, it } from "vitest";
import { searchPeople } from "@/features/admin/queries/admin-search.reads";
import { memoryDb, type MemoryDb } from "@/test/sqlite-pg";
import { guestHistory, searchCustomers } from "./customers.reads";

/**
 * The guest picker, the admin search bar and the delete check with people who
 * are only on the mailing list, asked of the real queries on an in-memory
 * database (test/sqlite-pg.ts). They come after every guest, so an imported
 * list never pushes a guest off the few shown.
 */

const TABLES = `
  CREATE TABLE customer (id text primary key, name text, email text, relay_email text, phone text, company text,
    user_id text, broker_id text,
    source text, marketing_consent_at text, marketing_consent_source text, marketing_unsubscribed_at text,
    sms_consent_at text, sms_opted_out_at text, resend_contact_id text, updated_at text);
  CREATE TABLE "user" (id text primary key, name text, first_name text, last_name text, email text,
    phone_number text, role text, updated_at text);
  CREATE TABLE broker (id text primary key, user_id text, name text, email text, phone text, is_team integer,
    is_active integer, updated_at text);
  CREATE TABLE owner_account (id text primary key, is_house integer);
  CREATE TABLE owner_account_member (owner_account_id text, user_id text, role text);
  CREATE TABLE trip (customer_id text, hidden_until_paid integer);
  CREATE TABLE inquiry (customer_id text);
  CREATE TABLE message (customer_id text, template text);
`;

const available = memoryDb("CREATE TABLE t (x text)") !== null;

function open(): MemoryDb {
  const db = memoryDb(TABLES);
  if (!db) throw new Error("This Node carries no SQLite.");
  return db;
}

/** A customer named Robin, changed on this day of December 2026. */
function robin(db: MemoryDb, id: string, day: number, over: Record<string, unknown> = {}): void {
  db.insert("customer", {
    id,
    name: `Robin ${id}`,
    email: `${id}@example.com`,
    source: "booking",
    updated_at: `2026-12-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    ...over,
  });
}

/** Two guests, and twelve newer rows from an import, of which one has asked about a trip. */
function mixed(): MemoryDb {
  const db = open();
  robin(db, "older-guest", 1);
  robin(db, "newer-guest", 2);
  for (let i = 0; i < 12; i += 1) robin(db, `list-${i}`, 10 + i, { source: "import:Boat show" });
  db.insert("inquiry", { customer_id: "list-3" });
  return db;
}

describe.skipIf(!available)("the guest picker", () => {
  it("shows every guest first, then the mailing list, marked", async () => {
    const found = await searchCustomers(mixed().q, "robin", null);
    expect(found.map((c) => [c.id, Boolean(c.listOnly)])).toEqual([
      ["list-3", false],
      ["newer-guest", false],
      ["older-guest", false],
      ["list-11", true],
      ["list-10", true],
      ["list-9", true],
      ["list-8", true],
      ["list-7", true],
      ["list-6", true],
      ["list-5", true],
    ]);
  });
});

describe.skipIf(!available)("the admin search bar", () => {
  it("keeps the guests when the mailing list alone would fill it", async () => {
    const found = await searchPeople(mixed().q, "robin", 5);
    expect(found.map((p) => [p.customerId, Boolean(p.listOnly)])).toEqual([
      ["list-3", false],
      ["newer-guest", false],
      ["older-guest", false],
      ["list-11", true],
      ["list-10", true],
    ]);
  });
});

describe.skipIf(!available)("guestHistory", () => {
  const YES = "2026-11-01T00:00:00.000Z";
  const LATER = "2026-11-02T00:00:00.000Z";
  const cases: [string, Record<string, unknown>, { optedOut: boolean; agreedToTexts: boolean }][] =
    [
      ["nothing said", {}, { optedOut: false, agreedToTexts: false }],
      [
        "gets marketing email, and is in Resend",
        { marketing_consent_at: YES, resend_contact_id: "rc_1" },
        { optedOut: false, agreedToTexts: false },
      ],
      [
        "unsubscribed",
        { marketing_consent_at: YES, marketing_unsubscribed_at: LATER },
        { optedOut: true, agreedToTexts: false },
      ],
      [
        "said yes again after unsubscribing",
        { marketing_consent_at: LATER, marketing_unsubscribed_at: YES },
        { optedOut: false, agreedToTexts: false },
      ],
      [
        "replied STOP",
        { sms_consent_at: YES, sms_opted_out_at: LATER },
        { optedOut: true, agreedToTexts: true },
      ],
      ["agreed to texts", { sms_consent_at: YES }, { optedOut: false, agreedToTexts: true }],
    ];

  it.each(cases)("%s", async (_, over, expected) => {
    const db = open();
    const id = "00000000-0000-4000-8000-000000000001";
    robin(db, id, 1, over);
    const history = await guestHistory(db.q, id);
    expect(history).not.toBeNull();
    expect({
      optedOut: Boolean(history?.optedOut),
      agreedToTexts: Boolean(history?.agreedToTexts),
    }).toEqual(expected);
    expect(Boolean(history?.tripsOrLeads)).toBe(false);
  });

  it("counts the emails written to them, but not the welcome email: marketing keeps nobody", async () => {
    const db = open();
    const id = "00000000-0000-4000-8000-000000000001";
    robin(db, id, 1);
    db.insert("message", { customer_id: id, template: "guest.welcome" });
    expect(Boolean((await guestHistory(db.q, id))?.messages)).toBe(false);
    db.insert("message", { customer_id: id, template: "guest.reply" });
    expect(Boolean((await guestHistory(db.q, id))?.messages)).toBe(true);
  });
});
