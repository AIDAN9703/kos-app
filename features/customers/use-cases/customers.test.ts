import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { phoneDigits } from "@/shared/domain/contact";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields, RuleError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import type { CustomerRow, NewCustomer } from "../customer.types";
import type { UserContact } from "../queries/customers.reads";

/**
 * The customer use cases against an in-memory customer table: the queries are
 * replaced by a fake with the same matching rules (email exact, phone by
 * digits with or without a US 1), so the tests read as rules, not mock calls.
 * A broker's clients are listed as such (the trips and leads behind them are
 * customers.reads' job, tested against the database).
 */
const store = vi.hoisted(() => ({
  customers: [] as CustomerRow[],
  users: [] as UserContact[],
  /** A broker's clients; `only` when every trip and lead on the customer is theirs. */
  clients: [] as { userId: string; customerId: string; only: boolean }[],
  events: [] as Record<string, unknown>[],
  locks: [] as string[],
  /** Runs when a contact lock is taken: a concurrent request that committed while we waited. */
  onLock: null as null | ((key: string) => void),
  /** What the use case queued for after COMMIT (ctx.after). */
  effects: [] as (() => Promise<unknown>)[],
  nextId: 1,
}));
const stripeEmail = vi.hoisted(() => ({ update: vi.fn(async (_i: unknown) => {}) }));

function sameDigits(stored: string | null, digits: string): boolean {
  const s = (stored ?? "").replace(/\D/g, "");
  return s === digits || s === `1${digits}` || `1${s}` === digits;
}

vi.mock("@/features/owner-accounts/queries/owner-accounts.writes", () => ({
  setOwnerSmsOptOutByPhone: vi.fn(async () => []),
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({
  getCustomer: async (_q: unknown, id: string) => store.customers.find((c) => c.id === id) ?? null,
  findCustomerByEmail: async (_q: unknown, email: string) =>
    store.customers.find((c) => c.email === email.trim().toLowerCase()) ?? null,
  findCustomersByPhone: async (_q: unknown, digits: string) =>
    store.customers.filter((c) => sameDigits(c.phone, digits)),
  findCustomerByUser: async (_q: unknown, userId: string) =>
    store.customers.find((c) => c.userId === userId) ?? null,
  getUserContact: async (_q: unknown, userId: string) =>
    store.users.find((u) => u.id === userId) ?? null,
  clientIdsOf: async (_q: unknown, userId: string, ids: string[]) =>
    new Set(
      ids.filter((id) => store.clients.some((c) => c.userId === userId && c.customerId === id))
    ),
  isOnlyClientOf: async (_q: unknown, userId: string, customerId: string) =>
    store.clients.some((c) => c.userId === userId && c.customerId === customerId && c.only),
}));

vi.mock("@/features/customers/queries/customers.writes", () => ({
  insertCustomer: async (_tx: unknown, row: NewCustomer) => {
    const created = blankCustomer({ ...row, id: `cust-${store.nextId++}` } as Partial<CustomerRow>);
    store.customers.push(created);
    return created;
  },
  lockCustomer: async (_tx: unknown, id: string) => {
    store.locks.push(`row:${id}`);
    const row = store.customers.find((c) => c.id === id);
    if (!row) throw new AccessDenied("That customer doesn't exist.", 404);
    return { ...row };
  },
  lockContactKey: async (_tx: unknown, key: string) => {
    store.locks.push(key);
    store.onLock?.(key);
  },
  updateCustomer: async (_tx: unknown, id: string, patch: Partial<NewCustomer>) => {
    const row = store.customers.find((c) => c.id === id)!;
    Object.assign(row, patch);
  },
  setSmsOptOutByPhone: async (_tx: unknown, digits: string, at: Date | null) => {
    const changed = store.customers.filter(
      (c) =>
        sameDigits(c.phone, digits) &&
        (at === null ? c.smsOptedOutAt !== null : c.smsOptedOutAt === null)
    );
    for (const c of changed) c.smsOptedOutAt = at;
    return changed.map((c) => c.id);
  },
}));

vi.mock("@/features/history/log", () => ({
  logEvent: async (_ctx: unknown, e: Record<string, unknown>) => {
    store.events.push(e);
    return `event-${store.events.length}`;
  },
}));
vi.mock("@/features/history/queries/events.reads", () => ({
  hasCustomerEventWith: async (
    _q: unknown,
    f: { customerId: string; type: string; field: string; value: string }
  ) =>
    store.events.some(
      (e) =>
        e.customerId === f.customerId &&
        e.type === f.type &&
        (e.data as Record<string, unknown> | undefined)?.[f.field] === f.value
    ),
}));
// Stripe after COMMIT: recorded, never called.
vi.mock("@/features/payments/use-cases/update-stripe-customer-email.flow", () => ({
  updateStripeCustomerEmailFlow: stripeEmail.update,
}));

const {
  customerForGuest,
  findOrCreateCustomer,
  linkCustomerToUser,
  recordConsent,
  recordMarketingUnsubscribe,
  recordSmsKeyword,
  setStripeCustomerId,
  updateCustomerDetails,
} = await import("./index");

const now = new Date("2026-10-22T15:00:00.000Z");
const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor = systemActor("test")): Ctx => ({
  tx,
  actor,
  now,
  after: (effect) => void store.effects.push(effect),
});
/** Runs what was queued for after COMMIT, as runUseCase does. */
async function commit(): Promise<void> {
  for (const effect of store.effects.splice(0)) await effect();
}
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };
const captain: Actor = { kind: "STAFF", userId: "captain-1", roles: ["captain"] };

function blankCustomer(c: Partial<CustomerRow>): CustomerRow {
  return {
    id: "cust-x",
    name: "Guest",
    email: null,
    phone: null,
    relayEmail: null,
    socialHandle: null,
    company: null,
    notes: null,
    userId: null,
    source: "booking",
    stripeCustomerId: null,
    marketingConsentAt: null,
    marketingConsentSource: null,
    marketingUnsubscribedAt: null,
    smsConsentAt: null,
    smsConsentSource: null,
    smsOptedOutAt: null,
    resendContactId: null,
    resendSyncedAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...c,
  };
}
const seed = (c: Partial<CustomerRow>) => {
  const row = blankCustomer(c);
  store.customers.push(row);
  return row;
};
const user = (u: Partial<UserContact> & Pick<UserContact, "id" | "email">): UserContact => {
  const row = {
    emailVerified: true,
    name: "Maria Lopez",
    phoneNumber: null,
    phoneVerified: false,
    ...u,
  };
  store.users.push(row);
  return row;
};

beforeEach(() => {
  store.customers = [];
  store.users = [];
  store.clients = [];
  store.events = [];
  store.locks = [];
  store.onLock = null;
  store.effects = [];
  store.nextId = 1;
  stripeEmail.update.mockClear();
});

describe("findOrCreateCustomer", () => {
  it("finds the customer by email, case and spaces aside, and fills only blanks", async () => {
    const maria = seed({
      id: "c-maria",
      name: "Maria",
      email: "maria@example.com",
      company: "Acme",
    });
    const out = await findOrCreateCustomer(ctx(admin), {
      name: "Maria Lopez",
      email: "  Maria@Example.COM ",
      phone: "(305) 555-1234",
      company: "Other Co",
      source: "staff",
    });
    expect(out).toEqual({ customerId: "c-maria", created: false });
    expect(maria.name).toBe("Maria");
    expect(maria.company).toBe("Acme");
    expect(maria.phone).toBe("+13055551234");
    // Both contact keys, email first, then the matched row: one order everywhere.
    expect(store.locks).toEqual(["email:maria@example.com", "phone:13055551234", "row:c-maria"]);
  });

  it("lets a public form find a customer but not change their phone or text consent", async () => {
    const maria = seed({ id: "c-maria", email: "maria@example.com" });
    const form = {
      name: "Maria",
      email: "maria@example.com",
      phone: "+1 786 555 0000",
      source: "inquiry",
      smsConsent: { given: true, source: "contact_form" },
      marketingConsent: { given: true, source: "contact_form" },
    };
    expect(await findOrCreateCustomer(ctx(), form)).toEqual({
      customerId: "c-maria",
      created: false,
    });
    expect(maria.phone).toBeNull();
    expect(maria.smsConsentAt).toBeNull();
    // Marketing consent is for the email the sender gave, which is this customer's.
    expect(maria.marketingConsentSource).toBe("contact_form");

    maria.phone = "+13055551234";
    await findOrCreateCustomer(ctx(), form);
    expect(maria.smsConsentAt).toBeNull();
    await findOrCreateCustomer(ctx(), { ...form, phone: "305-555-1234" });
    expect(maria.smsConsentSource).toBe("contact_form");
  });

  it("never matches on a relay address, and keeps it apart", async () => {
    seed({ id: "c-old", relayEmail: "abc@reply.boatsetter.com" });
    const out = await findOrCreateCustomer(ctx(), {
      name: "Jo",
      email: "abc@reply.boatsetter.com",
      source: "inquiry",
    });
    expect(out.created).toBe(true);
    const created = store.customers.find((c) => c.id === out.customerId)!;
    expect(created.email).toBeNull();
    expect(created.relayEmail).toBe("abc@reply.boatsetter.com");
  });

  it("matches one customer by phone digits, US 1 or not", async () => {
    seed({ id: "c-phone", phone: "+13055551234" });
    const out = await findOrCreateCustomer(ctx(), {
      name: "Sam",
      phone: "305.555.1234",
      source: "staff",
    });
    expect(out).toEqual({ customerId: "c-phone", created: false });
    expect(phoneDigits("305.555.1234")).toBe("3055551234");
  });

  it("creates a new customer when the phone is ambiguous or belongs to another email", async () => {
    seed({ id: "c-a", phone: "+13055551234" });
    seed({ id: "c-b", phone: "3055551234" });
    expect(
      (await findOrCreateCustomer(ctx(), { name: "X", phone: "3055551234", source: "staff" }))
        .created
    ).toBe(true);

    store.customers = [];
    seed({ id: "c-spouse", email: "spouse@example.com", phone: "+13055551234" });
    const out = await findOrCreateCustomer(ctx(), {
      name: "Me",
      email: "me@example.com",
      phone: "3055551234",
      source: "inquiry",
    });
    expect(out.created).toBe(true);
  });

  it("names a contact with no name after the email, then 'Guest'", async () => {
    const a = await findOrCreateCustomer(ctx(), {
      name: " ",
      email: "kim@example.com",
      source: "inquiry",
    });
    const b = await findOrCreateCustomer(ctx(), {
      name: "",
      relayEmail: "x@relay.getmyboat.com",
      source: "inquiry",
    });
    expect(store.customers.find((c) => c.id === a.customerId)!.name).toBe("kim");
    expect(store.customers.find((c) => c.id === b.customerId)!.name).toBe("Guest");
  });

  it("refuses a contact with nothing to reach them by", async () => {
    await expect(
      findOrCreateCustomer(ctx(), { name: " ", source: "inquiry" })
    ).rejects.toBeInstanceOf(InvalidFields);
  });

  it("refuses a guest asking for another user's customer", async () => {
    await expect(
      findOrCreateCustomer(ctx({ kind: "GUEST", userId: "u-1" }), {
        name: "X",
        email: "x@example.com",
        userId: "u-2",
        source: "booking",
      })
    ).rejects.toBeInstanceOf(AccessDenied);
  });

  it("prefers the user's own customer, and sets the user only on a new customer", async () => {
    seed({ id: "c-mine", userId: "u-1", email: null });
    seed({ id: "c-other", email: "taken@example.com" });
    const out = await findOrCreateCustomer(ctx(), {
      name: "Me",
      email: "taken@example.com",
      userId: "u-1",
      source: "booking",
    });
    expect(out).toEqual({ customerId: "c-mine", created: false });
    // The email belongs to another customer, so it isn't copied over.
    expect(store.customers.find((c) => c.id === "c-mine")!.email).toBeNull();

    const fresh = await findOrCreateCustomer(ctx(), {
      name: "New",
      email: "new@example.com",
      userId: "u-2",
      source: "booking",
    });
    expect(store.customers.find((c) => c.id === fresh.customerId)!.userId).toBe("u-2");
    const linkedByEmail = seed({ id: "c-email", email: "e@example.com" });
    await findOrCreateCustomer(ctx(), {
      name: "E",
      email: "e@example.com",
      userId: "u-3",
      source: "booking",
    });
    expect(linkedByEmail.userId).toBeNull();
  });

  it("refuses a broker another customer's email or phone, and makes or fills nothing", async () => {
    const maria = seed({ id: "c-maria", email: "maria@example.com", phone: "+13055551234" });
    const already = "Already a KOS guest. Ask the team to add this trip for you.";
    for (const contact of [
      { email: "maria@example.com" },
      { email: "new@example.com", phone: "(305) 555-1234" },
    ]) {
      await expect(
        findOrCreateCustomer(ctx(broker), { name: "Maria", ...contact, source: "staff" })
      ).rejects.toThrow(already);
    }
    expect(store.customers).toEqual([maria]);
    expect(maria.name).toBe("Guest");
    expect(store.events).toEqual([]);
  });

  it("reuses a broker's own client, and makes a new one for a new guest", async () => {
    seed({ id: "c-mine", email: "mine@example.com" });
    store.clients.push({ userId: "broker-1", customerId: "c-mine", only: true });
    const contact = { name: "Mine", email: "mine@example.com", source: "staff" };
    expect(await findOrCreateCustomer(ctx(broker), contact)).toEqual({
      customerId: "c-mine",
      created: false,
    });
    const fresh = await findOrCreateCustomer(ctx(broker), {
      name: "Sam",
      email: "sam@example.com",
      source: "staff",
    });
    expect(fresh.created).toBe(true);
  });

  it("records consent given on the form, and withdraws nothing when it isn't", async () => {
    seed({
      id: "c-1",
      email: "a@example.com",
      smsConsentAt: new Date("2026-01-01"),
      smsConsentSource: "legacy:booking_form",
    });
    await findOrCreateCustomer(ctx(), {
      name: "A",
      email: "a@example.com",
      source: "booking",
      smsConsent: { given: false, source: "booking_form" },
      marketingConsent: { given: true, source: "booking_form" },
    });
    const c = store.customers[0];
    expect(c.smsConsentAt).toEqual(new Date("2026-01-01"));
    expect(c.marketingConsentAt).toEqual(now);
    expect(c.marketingConsentSource).toBe("booking_form");
    expect(store.events.map((e) => e.type)).toEqual(["customer.consent_changed"]);
  });
});

describe("linkCustomerToUser", () => {
  it("links the unlinked customer with the verified email, once", async () => {
    user({
      id: "u-1",
      email: "maria@example.com",
      phoneNumber: "+13055551234",
      phoneVerified: true,
    });
    const maria = seed({ id: "c-maria", email: "maria@example.com" });
    expect(await linkCustomerToUser(ctx(), { userId: "u-1" })).toEqual({
      customerId: "c-maria",
      linked: true,
    });
    expect(maria.userId).toBe("u-1");
    expect(maria.phone).toBe("+13055551234");
    expect(store.events[0]).toMatchObject({
      type: "customer.linked",
      customerId: "c-maria",
      subjectUserId: "u-1",
    });
    expect(await linkCustomerToUser(ctx(), { userId: "u-1" })).toEqual({
      customerId: "c-maria",
      linked: false,
    });
    expect(store.events).toHaveLength(1);
  });

  it("does nothing for an unverified email", async () => {
    user({ id: "u-1", email: "maria@example.com", emailVerified: false });
    const maria = seed({ id: "c-maria", email: "maria@example.com" });
    expect(await linkCustomerToUser(ctx(), { userId: "u-1" })).toEqual({
      customerId: null,
      linked: false,
    });
    expect(maria.userId).toBeNull();
  });

  it("never relinks a customer that belongs to another user", async () => {
    user({ id: "u-2", email: "maria@example.com" });
    seed({ id: "c-maria", email: "maria@example.com", userId: "u-1" });
    expect(await linkCustomerToUser(ctx(), { userId: "u-2" })).toEqual({
      customerId: null,
      linked: false,
    });
  });

  it("creates the customer for a verified account that has none", async () => {
    user({ id: "u-1", email: "new@example.com", name: "New Person" });
    const out = await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(out.linked).toBe(true);
    expect(store.customers[0]).toMatchObject({
      email: "new@example.com",
      userId: "u-1",
      source: "account",
      name: "New Person",
    });
  });

  it("lets a guest link only themselves", async () => {
    user({ id: "u-1", email: "a@example.com" });
    await expect(
      linkCustomerToUser(ctx({ kind: "GUEST", userId: "u-2" }), { userId: "u-1" })
    ).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("linkCustomerToUser: the email follows a confirmed login email", () => {
  it("copies a changed login email onto their customer, logs it and updates Stripe after COMMIT", async () => {
    user({ id: "u-1", email: "new@example.com" });
    const maria = seed({
      id: "c-maria",
      email: "old@example.com",
      userId: "u-1",
      stripeCustomerId: "cus_A",
    });
    expect(await linkCustomerToUser(ctx(), { userId: "u-1" })).toEqual({
      customerId: "c-maria",
      linked: false,
    });
    expect(maria.email).toBe("new@example.com");
    expect(maria.updatedAt).toEqual(now);
    // The email's lock before the row's, as every customer write takes them.
    expect(store.locks).toEqual(["email:new@example.com", "row:c-maria"]);
    expect(store.events).toEqual([
      expect.objectContaining({
        type: "customer.updated",
        customerId: "c-maria",
        subjectUserId: "u-1",
        summary: "Email updated to match their login: old@example.com → new@example.com",
        before: { email: "old@example.com" },
        after: { email: "new@example.com" },
      }),
    ]);
    expect(stripeEmail.update).not.toHaveBeenCalled();
    await commit();
    expect(stripeEmail.update).toHaveBeenCalledWith({
      customerId: "c-maria",
      stripeCustomerId: "cus_A",
      email: "new@example.com",
    });
  });

  it("does nothing on a second confirmation with the same email", async () => {
    user({ id: "u-1", email: "new@example.com" });
    seed({ id: "c-maria", email: "old@example.com", userId: "u-1", stripeCustomerId: "cus_A" });
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    await commit();
    store.locks = [];
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    await commit();
    expect(store.events).toHaveLength(1);
    expect(store.locks).toEqual([]);
    expect(stripeEmail.update).toHaveBeenCalledTimes(1);
  });

  it("compares normalized emails, and queues Stripe only on a real change", async () => {
    // A login email in another case is the same address: nothing to copy.
    user({ id: "u-1", email: " Maria@Example.COM " });
    const maria = seed({
      id: "c-maria",
      email: "maria@example.com",
      userId: "u-1",
      stripeCustomerId: "cus_A",
    });
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(maria.email).toBe("maria@example.com");
    expect(store.effects).toHaveLength(0);

    // A real change with no Stripe customer yet: copied, nothing for Stripe.
    user({ id: "u-2", email: "kim.new@example.com" });
    const kim = seed({ id: "c-kim", email: "kim@example.com", userId: "u-2" });
    await linkCustomerToUser(ctx(), { userId: "u-2" });
    expect(kim.email).toBe("kim.new@example.com");
    expect(store.effects).toHaveLength(0);

    // A customer with no email gets the login's.
    user({ id: "u-3", email: "jo@example.com" });
    const jo = seed({ id: "c-jo", email: null, userId: "u-3" });
    await linkCustomerToUser(ctx(), { userId: "u-3" });
    expect(jo.email).toBe("jo@example.com");
    expect(store.events.at(-1)).toMatchObject({
      summary: "Email updated to match their login: none → jo@example.com",
    });
  });

  it("never copies an unconfirmed login email (an admin's edit, until they type a code)", async () => {
    user({ id: "u-1", email: "typo@example.com", emailVerified: false });
    const maria = seed({ id: "c-maria", email: "old@example.com", userId: "u-1" });
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(maria.email).toBe("old@example.com");
    expect(store.events).toHaveLength(0);
    expect(store.locks).toEqual([]);
  });

  it("never copies a relay or stand-in login address", async () => {
    user({ id: "u-1", email: "abc@reply.boatsetter.com" });
    const relay = seed({ id: "c-relay", email: "real@example.com", userId: "u-1" });
    user({ id: "u-2", email: "leo.captain@kos.placeholder" });
    const leo = seed({ id: "c-leo", email: "leo@example.com", userId: "u-2" });
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    await linkCustomerToUser(ctx(), { userId: "u-2" });
    expect(relay.email).toBe("real@example.com");
    expect(leo.email).toBe("leo@example.com");
    expect(store.events).toHaveLength(0);
  });

  it("leaves both customers alone when another has the address, and notes it once", async () => {
    user({ id: "u-1", email: "shared@example.com" });
    const maria = seed({
      id: "c-maria",
      email: "old@example.com",
      userId: "u-1",
      stripeCustomerId: "cus_A",
    });
    const other = seed({ id: "c-other", email: "shared@example.com" });
    expect(await linkCustomerToUser(ctx(), { userId: "u-1" })).toEqual({
      customerId: "c-maria",
      linked: false,
    });
    expect(maria.email).toBe("old@example.com");
    expect(maria.updatedAt).toEqual(new Date("2026-01-01T00:00:00Z"));
    expect(other).toMatchObject({ email: "shared@example.com", userId: null });
    expect(store.events).toEqual([
      expect.objectContaining({
        type: "customer.email_clash",
        customerId: "c-maria",
        subjectUserId: "u-1",
        summary:
          "Their login email changed to shared@example.com, but another guest record already uses it, so trip emails still go to old@example.com. Staff: sort it out by hand.",
        data: {
          loginEmail: "shared@example.com",
          email: "old@example.com",
          otherCustomerId: "c-other",
        },
      }),
    ]);
    // Every sign-in runs this: the note stays one.
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(store.events).toHaveLength(1);
    await commit();
    expect(stripeEmail.update).not.toHaveBeenCalled();

    // Once staff free the address, the next sign-in copies it.
    other.email = "other@example.com";
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(maria.email).toBe("shared@example.com");
    expect(store.events.at(-1)).toMatchObject({ type: "customer.updated" });
  });

  it("does the same when the other customer belongs to another login", async () => {
    user({ id: "u-1", email: "shared@example.com" });
    const maria = seed({ id: "c-maria", email: null, userId: "u-1" });
    seed({ id: "c-other", email: "shared@example.com", userId: "u-2" });
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(maria.email).toBeNull();
    expect(store.events[0]).toMatchObject({
      type: "customer.email_clash",
      summary: expect.stringContaining("so trip emails have no address."),
    });
  });

  it("re-checks under the lock: a sign-in that copied it meanwhile wins", async () => {
    user({ id: "u-1", email: "new@example.com" });
    const maria = seed({ id: "c-maria", email: "old@example.com", userId: "u-1" });
    store.onLock = () => void (maria.email = "new@example.com");
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(store.events).toHaveLength(0);
  });

  it("re-reads the login under the lock: an older address never lands over a newer one", async () => {
    const login = user({ id: "u-1", email: "new@example.com" });
    const maria = seed({
      id: "c-maria",
      email: "old@example.com",
      userId: "u-1",
      stripeCustomerId: "cus_A",
    });
    // A second change committed while this run waited for the lock.
    store.onLock = () => void (login.email = "newer@example.com");
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(maria.email).toBe("old@example.com");
    expect(store.events).toHaveLength(0);
    expect(store.effects).toHaveLength(0);
    // That change's own run copies the newer one.
    store.onLock = null;
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(maria.email).toBe("newer@example.com");
    expect(store.events).toHaveLength(1);
  });
});

describe("customerForGuest", () => {
  it("returns the linked customer, or links by verified email", async () => {
    user({ id: "u-1", email: "a@example.com" });
    seed({ id: "c-a", email: "a@example.com" });
    expect(
      (await customerForGuest(ctx({ kind: "GUEST", userId: "u-1" }), { userId: "u-1" })).id
    ).toBe("c-a");
    expect(
      (await customerForGuest(ctx({ kind: "GUEST", userId: "u-1" }), { userId: "u-1" })).id
    ).toBe("c-a");
  });

  it("creates one for a verified email no customer has (linkCustomerToUser)", async () => {
    user({ id: "u-1", email: "fresh@example.com" });
    const c = await customerForGuest(ctx({ kind: "GUEST", userId: "u-1" }), { userId: "u-1" });
    expect(c).toMatchObject({ email: "fresh@example.com", userId: "u-1", source: "account" });
  });

  it("never puts an unverified email on a customer, even one nobody has", async () => {
    // Staff booking for that email later would match it, and the trips would show to this user.
    user({ id: "u-1", email: "stranger@example.com", emailVerified: false, phoneVerified: true });
    await expect(
      customerForGuest(ctx({ kind: "GUEST", userId: "u-1" }), { userId: "u-1" })
    ).rejects.toThrow("Verify your email to book.");
    expect(store.customers).toHaveLength(0);
  });

  it("sets a verified relay address apart, and returns the customer a racing request made", async () => {
    user({
      id: "u-1",
      email: "abc@reply.boatsetter.com",
      phoneNumber: "+13055551234",
      phoneVerified: true,
    });
    const c = await customerForGuest(ctx({ kind: "GUEST", userId: "u-1" }), { userId: "u-1" });
    expect(c).toMatchObject({
      email: null,
      relayEmail: "abc@reply.boatsetter.com",
      phone: "+13055551234",
      userId: "u-1",
    });

    store.customers = [];
    user({ id: "u-2", email: "def@reply.boatsetter.com" });
    store.onLock = () => void seed({ id: "c-raced", userId: "u-2" });
    const raced = await customerForGuest(ctx({ kind: "GUEST", userId: "u-2" }), { userId: "u-2" });
    expect(raced.id).toBe("c-raced");
    expect(store.customers).toHaveLength(1);
  });

  it("asks an unverified user to verify when a customer already has the email", async () => {
    user({ id: "u-1", email: "victim@example.com", emailVerified: false });
    seed({ id: "c-victim", email: "victim@example.com" });
    const attempt = customerForGuest(ctx({ kind: "GUEST", userId: "u-1" }), { userId: "u-1" });
    await expect(attempt).rejects.toBeInstanceOf(RuleError);
    await expect(
      customerForGuest(ctx({ kind: "GUEST", userId: "u-1" }), { userId: "u-1" })
    ).rejects.toThrow("Verify your email to book.");
    expect(store.customers.find((c) => c.id === "c-victim")!.userId).toBeNull();
  });
});

describe("recordConsent", () => {
  it("records marketing consent with its source once, then an unsubscribe", async () => {
    seed({ id: "c-1" });
    await recordConsent(ctx(admin), {
      customerId: "c-1",
      kind: "MARKETING_EMAIL",
      given: true,
      source: "staff:admin-1",
    });
    await recordConsent(ctx(admin), {
      customerId: "c-1",
      kind: "MARKETING_EMAIL",
      given: true,
      source: "again",
    });
    expect(store.customers[0].marketingConsentSource).toBe("staff:admin-1");
    await recordConsent(ctx(admin), {
      customerId: "c-1",
      kind: "MARKETING_EMAIL",
      given: false,
      source: "",
    });
    expect(store.customers[0].marketingUnsubscribedAt).toEqual(now);
    expect(store.customers[0].marketingConsentAt).toEqual(now);
    expect(store.events.map((e) => e.summary)).toEqual([
      "Marketing email: consent given",
      "Marketing email: consent withdrawn",
    ]);
  });

  it("clears SMS consent when withdrawn, and leaves a STOP alone", async () => {
    seed({ id: "c-1", smsConsentAt: now, smsConsentSource: "booking_form", smsOptedOutAt: now });
    await recordConsent(ctx(admin), { customerId: "c-1", kind: "SMS", given: false, source: "" });
    expect(store.customers[0]).toMatchObject({
      smsConsentAt: null,
      smsConsentSource: null,
      smsOptedOutAt: now,
    });
  });

  it("lets a guest change only their own, and refuses staff without customer:edit", async () => {
    seed({ id: "c-1", userId: "u-1" });
    const change = { customerId: "c-1", kind: "SMS" as const, given: true, source: "profile" };
    await expect(
      recordConsent(ctx({ kind: "GUEST", userId: "u-2" }), change)
    ).rejects.toBeInstanceOf(AccessDenied);
    await expect(recordConsent(ctx(captain), change)).rejects.toBeInstanceOf(AccessDenied);
    await recordConsent(ctx({ kind: "GUEST", userId: "u-1" }), change);
    expect(store.customers[0].smsConsentSource).toBe("profile");
  });
});

describe("updateCustomerDetails", () => {
  it("cleans and logs only what changed", async () => {
    seed({ id: "c-1", name: "Maria", email: "old@example.com" });
    await updateCustomerDetails(ctx(admin), {
      customerId: "c-1",
      patch: { name: "Maria", email: " New@Example.com ", phone: "305 555 1234", notes: "  " },
    });
    expect(store.customers[0]).toMatchObject({
      email: "new@example.com",
      phone: "+13055551234",
      notes: null,
    });
    expect(store.events[0]).toMatchObject({
      type: "customer.updated",
      before: { email: "old@example.com", phone: null },
      after: { email: "new@example.com", phone: "+13055551234" },
    });
    // The email's lock before the row's, as findOrCreateCustomer takes them.
    expect(store.locks).toEqual(["email:new@example.com", "row:c-1"]);
  });

  it("refuses a relay address, a taken email, a blank name and non-staff", async () => {
    seed({ id: "c-1", name: "A" });
    seed({ id: "c-2", email: "taken@example.com" });
    const update = (
      patch: Parameters<typeof updateCustomerDetails>[1]["patch"],
      actor: Actor = admin
    ) => updateCustomerDetails(ctx(actor), { customerId: "c-1", patch });
    await expect(update({ email: "x@reply.boatsetter.com" })).rejects.toBeInstanceOf(InvalidFields);
    await expect(update({ email: "taken@example.com" })).rejects.toBeInstanceOf(ConflictError);
    await expect(update({ name: " " })).rejects.toBeInstanceOf(InvalidFields);
    await expect(update({ name: "B" }, { kind: "GUEST", userId: "u-1" })).rejects.toBeInstanceOf(
      AccessDenied
    );
  });
});

describe("updateCustomerDetails by a broker", () => {
  const rename = (customerId: string) =>
    updateCustomerDetails(ctx(broker), { customerId, patch: { name: "Renamed" } });
  const team = "Only the KOS team can change this guest.";

  it("changes a client who is theirs alone", async () => {
    const mine = seed({ id: "c-mine" });
    store.clients.push({ userId: "broker-1", customerId: "c-mine", only: true });
    await rename("c-mine");
    expect(mine.name).toBe("Renamed");
  });

  it("leaves anyone else's guest, a shared client and a client with a login to the team", async () => {
    seed({ id: "c-kos" });
    seed({ id: "c-shared" });
    seed({ id: "c-login", userId: "u-1" });
    store.clients.push(
      { userId: "broker-1", customerId: "c-shared", only: false },
      { userId: "broker-1", customerId: "c-login", only: true }
    );
    for (const id of ["c-kos", "c-shared", "c-login"]) {
      await expect(rename(id)).rejects.toThrow(team);
    }
    expect(store.customers.every((c) => c.name === "Guest")).toBe(true);
  });
});

describe("updateCustomerDetails on a customer with a login", () => {
  it("refuses an email other than the login's confirmed one: the next sign-in would put it back", async () => {
    user({ id: "u-1", email: "maria@example.com" });
    const maria = seed({ id: "c-1", email: "maria@example.com", userId: "u-1" });
    await expect(
      updateCustomerDetails(ctx(admin), { customerId: "c-1", patch: { email: "work@example.com" } })
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      updateCustomerDetails(ctx(admin), { customerId: "c-1", patch: { email: "" } })
    ).rejects.toBeInstanceOf(InvalidFields);
    // Other details still save.
    await updateCustomerDetails(ctx(admin), { customerId: "c-1", patch: { phone: "3055551234" } });
    expect(maria).toMatchObject({ email: "maria@example.com", phone: "+13055551234" });
  });

  it("allows the login's own confirmed email (what the next sign-in would do)", async () => {
    user({ id: "u-1", email: "new@example.com" });
    const maria = seed({ id: "c-1", email: "old@example.com", userId: "u-1" });
    await updateCustomerDetails(ctx(admin), {
      customerId: "c-1",
      patch: { email: "New@Example.com" },
    });
    expect(maria.email).toBe("new@example.com");
  });

  it("refuses even the login's email while it's unconfirmed", async () => {
    user({ id: "u-1", email: "typo@example.com", emailVerified: false });
    seed({ id: "c-1", email: "old@example.com", userId: "u-1" });
    await expect(
      updateCustomerDetails(ctx(admin), { customerId: "c-1", patch: { email: "typo@example.com" } })
    ).rejects.toBeInstanceOf(InvalidFields);
  });

  it("allows any email when the login's is a relay or stand-in address (never copied)", async () => {
    user({ id: "u-1", email: "abc@reply.boatsetter.com" });
    const relay = seed({ id: "c-1", email: null, userId: "u-1" });
    await updateCustomerDetails(ctx(admin), {
      customerId: "c-1",
      patch: { email: "real@example.com" },
    });
    expect(relay.email).toBe("real@example.com");
    user({ id: "u-2", email: "leo@kos.placeholder" });
    const leo = seed({ id: "c-2", email: null, userId: "u-2" });
    await updateCustomerDetails(ctx(admin), {
      customerId: "c-2",
      patch: { email: "leo@example.com" },
    });
    expect(leo.email).toBe("leo@example.com");
  });
});

describe("recordSmsKeyword", () => {
  it("STOP opts out every customer with the number, once; START clears it", async () => {
    seed({ id: "c-1", phone: "+13055551234" });
    seed({ id: "c-2", phone: "305-555-1234" });
    seed({ id: "c-3", phone: "+13055559999" });
    expect(await recordSmsKeyword(ctx(), { phone: "+13055551234", keyword: "STOP" })).toEqual({
      customers: 2,
      owners: 0,
    });
    expect(await recordSmsKeyword(ctx(), { phone: "+13055551234", keyword: "STOP" })).toEqual({
      customers: 0,
      owners: 0,
    });
    expect(store.customers.map((c) => c.smsOptedOutAt)).toEqual([now, now, null]);
    expect(await recordSmsKeyword(ctx(), { phone: "3055551234", keyword: "START" })).toEqual({
      customers: 2,
      owners: 0,
    });
    expect(store.events).toHaveLength(4);
    expect(await recordSmsKeyword(ctx(), { phone: "12", keyword: "STOP" })).toEqual({
      customers: 0,
      owners: 0,
    });
  });
});

describe("recordMarketingUnsubscribe", () => {
  it("unsubscribes the customer, but not over a newer consent", async () => {
    seed({
      id: "c-1",
      email: "a@example.com",
      marketingConsentAt: new Date("2026-10-01"),
      marketingConsentSource: "x",
    });
    await recordMarketingUnsubscribe(ctx(), { email: "A@example.com", at: new Date("2026-09-01") });
    expect(store.customers[0].marketingUnsubscribedAt).toBeNull();
    await recordMarketingUnsubscribe(ctx(), { email: "a@example.com", at: new Date("2026-10-05") });
    expect(store.customers[0].marketingUnsubscribedAt).toEqual(new Date("2026-10-05"));
    await recordMarketingUnsubscribe(ctx(), { email: "a@example.com", at: new Date("2026-10-06") });
    expect(store.events).toHaveLength(1);
    await recordMarketingUnsubscribe(ctx(), { email: "nobody@example.com", at: now });
  });
});

describe("setStripeCustomerId", () => {
  it("keeps the first id", async () => {
    seed({ id: "c-1" });
    await setStripeCustomerId(ctx(), { customerId: "c-1", stripeCustomerId: "cus_A" });
    await setStripeCustomerId(ctx(), { customerId: "c-1", stripeCustomerId: "cus_B" });
    expect(store.customers[0].stripeCustomerId).toBe("cus_A");
    await expect(
      setStripeCustomerId(ctx(), { customerId: "c-1", stripeCustomerId: "nope" })
    ).rejects.toBeInstanceOf(InvalidFields);
  });
});
