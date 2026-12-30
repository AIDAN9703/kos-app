import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import {
  OFFER_TEXTS_AGREEMENT,
  offerTextsSwitchAgreement,
} from "@/features/marketing/domain/text-words";
import { phoneDigits } from "@/shared/domain/contact";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields, RuleError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import type { CustomerRow, NewCustomer } from "../customer.types";
import { isListSource } from "../domain/list-only";
import type { UserContact } from "../queries/customers.reads";

/**
 * The customer use cases against an in-memory customer table: the queries are
 * replaced by a fake with the same matching rules (email exact, phone by
 * digits with or without a US 1), so the tests read as rules, not mock calls.
 * A broker's clients are the customers linked to their broker record
 * (customer.broker_id).
 */
const store = vi.hoisted(() => ({
  customers: [] as CustomerRow[],
  users: [] as UserContact[],
  /** Broker records by login: broker-1's clients carry brokerId "brk-1". */
  brokers: [
    { id: "brk-1", userId: "broker-1", name: "Bo Broker", working: true },
    { id: "brk-2", userId: "broker-2", name: "Cy Broker", working: true },
    { id: "brk-3", userId: "broker-3", name: "Di Broker", working: false },
  ],
  events: [] as Record<string, unknown>[],
  /** Customers with a trip or a lead. */
  dealings: [] as string[],
  /** Customers who were sent an email or a text. */
  messaged: [] as string[],
  locks: [] as string[],
  /** Runs when a contact lock is taken: a concurrent request that committed while we waited. */
  onLock: null as null | ((key: string) => void),
  /** What the use case queued for after COMMIT (ctx.after). */
  effects: [] as (() => Promise<unknown>)[],
  /** Offer picks moved from one record to another. */
  picksMoved: [] as { from: string; to: string }[],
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
  findLoginsByContact: async (_q: unknown, c: { email: string | null; digits: string | null }) =>
    store.users
      .filter(
        (u) =>
          (c.email !== null && u.email.toLowerCase() === c.email) ||
          (c.digits !== null && sameDigits(u.phoneNumber, c.digits))
      )
      .map((u) => ({
        userId: u.id,
        customerId: store.customers.find((x) => x.userId === u.id)?.id ?? null,
      })),
  clientIdsOf: async (_q: unknown, userId: string, ids: string[]) => {
    const record = store.brokers.find((b) => b.userId === userId);
    return new Set(
      ids.filter((id) => store.customers.some((c) => c.id === id && c.brokerId === record?.id))
    );
  },
  getOwnBrokerRecord: async (_q: unknown, userId: string) => {
    const record = store.brokers.find((b) => b.userId === userId);
    return record ? { id: record.id, name: record.name, isActive: record.working } : null;
  },
  guestHistory: async (_q: unknown, id: string) => {
    const c = store.customers.find((x) => x.id === id);
    if (!c) return null;
    return {
      tripsOrLeads: store.dealings.includes(id),
      messages: store.messaged.includes(id),
      optedOut: c.marketingUnsubscribedAt !== null || c.smsOptedOutAt !== null,
      agreedToTexts: c.smsConsentAt !== null,
      ownerTeam: false,
      clientOf: c.brokerId,
    };
  },
  getWorkingBroker: async (_q: unknown, brokerId: string) => {
    const record = store.brokers.find((b) => b.id === brokerId && b.working);
    return record ? { brokerId: record.id, userId: record.userId, name: record.name } : null;
  },
}));
// Seeded customers have no trips or leads unless a test says so (store.dealings).
vi.mock("@/features/customers/queries/list-only.reads", () => ({
  isListOnlyCustomer: async (_q: unknown, id: string) => {
    const c = store.customers.find((x) => x.id === id);
    return !!c && isListSource(c.source) && c.userId === null && !store.dealings.includes(id);
  },
}));
vi.mock("@/features/commissions/queries/commissions.reads", () => ({
  getBrokerNames: async (_q: unknown, ids: string[]) =>
    new Map(store.brokers.filter((b) => ids.includes(b.id)).map((b) => [b.id, b.name])),
}));

vi.mock("@/features/customers/queries/customers.writes", () => ({
  NO_OFFER_TEXTS: {
    marketingSmsConsentAt: null,
    marketingSmsConsentSource: null,
    marketingSmsConsentPhone: null,
  },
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
  fillLoginDetails: async (_tx: unknown, userId: string, patch: Partial<UserContact>) => {
    Object.assign(store.users.find((u) => u.id === userId)!, patch);
  },
  deleteCustomer: async (_tx: unknown, id: string) => {
    store.customers = store.customers.filter((c) => c.id !== id);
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

// An offer's picks go when the record they're on is deleted: after that there are none to move.
vi.mock("@/features/offers/queries/offers.writes", () => ({
  moveOfferPicks: async (_q: unknown, from: string, to: string) => {
    if (store.customers.some((c) => c.id === from)) store.picksMoved.push({ from, to });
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
  addClient,
  findOrCreateCustomer,
  linkCustomerToUser,
  recordConsent,
  recordMarketingUnsubscribe,
  recordSmsKeyword,
  setClientBroker,
  updateCustomerDetails,
} = await import("./index");
const { customerForGuest } = await import("./customer-for-guest");
const { nameCustomerFromAccount } = await import("./name-customer-from-account");
const { phoneCustomerFromAccount } = await import("./phone-customer-from-account");
const { setStripeCustomerId } = await import("./set-stripe-customer-id");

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
    brokerId: null,
    source: "booking",
    stripeCustomerId: null,
    marketingConsentAt: null,
    marketingConsentSource: null,
    marketingUnsubscribedAt: null,
    smsConsentAt: null,
    smsConsentSource: null,
    smsOptedOutAt: null,
    marketingSmsConsentAt: null,
    marketingSmsConsentSource: null,
    marketingSmsConsentPhone: null,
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
    firstName: "Maria",
    lastName: "Lopez",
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
  store.events = [];
  store.dealings = [];
  store.messaged = [];
  store.locks = [];
  store.onLock = null;
  store.effects = [];
  store.picksMoved = [];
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
    expect(out).toEqual({ customerId: "c-maria", created: false, matchedBy: "EMAIL" });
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
      matchedBy: "EMAIL",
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

  it("keeps a yes to offers by text apart from trip texts, with the number and the words", async () => {
    const form = {
      name: "Maria",
      email: "maria@example.com",
      phone: "305-555-1234",
      source: "inquiry",
      offerTextsConsent: { given: true, source: "website:home" },
    };
    await findOrCreateCustomer(ctx(), form);
    expect(store.customers[0]).toMatchObject({
      smsConsentAt: null,
      marketingSmsConsentAt: now,
      marketingSmsConsentSource: "website:home",
      marketingSmsConsentPhone: "+13055551234",
    });
    expect(store.events.at(-1)).toMatchObject({
      type: "customer.consent_changed",
      summary: "Marketing SMS: consent given",
      data: { kind: "SMS_MARKETING", given: true, agreedTo: OFFER_TEXTS_AGREEMENT },
    });
    // The same yes again changes nothing.
    const events = store.events.length;
    await findOrCreateCustomer(ctx(), form);
    expect(store.events).toHaveLength(events);
  });

  it("doesn't take a yes to offers by text for a number that isn't the customer's", async () => {
    const maria = seed({ id: "c-maria", email: "maria@example.com", phone: "+13055551234" });
    const form = {
      name: "Maria",
      email: "maria@example.com",
      phone: "786-555-0000",
      source: "inquiry",
      offerTextsConsent: { given: true, source: "website:home" },
    };
    await findOrCreateCustomer(ctx(), form);
    expect(maria.marketingSmsConsentAt).toBeNull();
    await findOrCreateCustomer(ctx(), { ...form, phone: "(305) 555-1234" });
    expect(maria.marketingSmsConsentPhone).toBe("+13055551234");
  });

  it("takes a yes from someone's own profile, with their phone when KOS had none", async () => {
    const maria = seed({ id: "c-maria", userId: "u-1" });
    const agreedTo = offerTextsSwitchAgreement("(305) 555-1234");
    await findOrCreateCustomer(ctx({ kind: "GUEST", userId: "u-1" }), {
      userId: "u-1",
      name: "Maria",
      phone: "+13055551234",
      source: "account",
      offerTextsConsent: { given: true, source: "profile settings", agreedTo },
    });
    expect(maria).toMatchObject({
      phone: "+13055551234",
      marketingSmsConsentAt: now,
      marketingSmsConsentPhone: "+13055551234",
    });
    expect(store.events.at(-1)).toMatchObject({ data: { agreedTo } });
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
    expect(out).toEqual({ customerId: "c-phone", created: false, matchedBy: "PHONE" });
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
    expect(out).toEqual({ customerId: "c-mine", created: false, matchedBy: "USER" });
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
    const already = "Already a KOS guest. Ask the team.";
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

  it("refuses a broker any login's email or phone, unless that login's guest is already their client", async () => {
    const already = "Already a KOS guest. Ask the team.";
    // Before their first verified sign-in a login has no guest record: still not the broker's to take.
    user({ id: "u-staff", email: "jo@kos.example", emailVerified: false });
    user({ id: "broker-1", email: "bo@broker.example", phoneNumber: "+13055550111" });
    for (const contact of [
      { email: "Jo@KOS.example" },
      { email: "bo@broker.example" },
      { phone: "(305) 555-0111" },
    ]) {
      await expect(
        findOrCreateCustomer(ctx(broker), { name: "Someone", ...contact, source: "staff" })
      ).rejects.toThrow(already);
    }
    expect(store.customers).toEqual([]);
    // A client of theirs who has since signed in is still theirs to find.
    user({ id: "u-client", email: "client@example.com" });
    seed({ id: "c-client", email: "client@example.com", userId: "u-client", brokerId: "brk-1" });
    expect(
      await findOrCreateCustomer(ctx(broker), {
        name: "Client",
        email: "client@example.com",
        source: "staff",
      })
    ).toMatchObject({ customerId: "c-client", created: false });
  });

  it("reuses a broker's own client, and makes a new guest their client", async () => {
    seed({ id: "c-mine", email: "mine@example.com", brokerId: "brk-1" });
    const contact = { name: "Mine", email: "mine@example.com", source: "staff" };
    expect(await findOrCreateCustomer(ctx(broker), contact)).toEqual({
      customerId: "c-mine",
      created: false,
      matchedBy: "EMAIL",
    });
    const fresh = await findOrCreateCustomer(ctx(broker), {
      name: "Sam",
      email: "sam@example.com",
      source: "staff",
    });
    expect(fresh).toMatchObject({ created: true, matchedBy: null });
    expect(store.customers.find((c) => c.id === fresh.customerId)?.brokerId).toBe("brk-1");
    expect(store.events.at(-1)).toMatchObject({
      type: "customer.broker_set",
      customerId: fresh.customerId,
      summary: "Client of Bo Broker",
      after: { brokerId: "brk-1" },
    });
    const kos = await findOrCreateCustomer(ctx(admin), { name: "Kai", source: "staff" });
    expect(store.customers.find((c) => c.id === kos.customerId)?.brokerId).toBeNull();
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

describe("findOrCreateCustomer and the mailing list", () => {
  const lead = {
    name: "Robin Reyes",
    email: "robin@example.com",
    phone: "305 555 0101",
    source: "website:home",
    smsConsent: { given: true, source: "contact_form" },
  };
  const listed = (over: Partial<CustomerRow> = {}) =>
    seed({
      id: "c-robin",
      name: "robin",
      email: "robin@example.com",
      source: "import:Boat show",
      ...over,
    });

  it("makes someone's first form theirs: the same person, with their name, phone and text agreement", async () => {
    const robin = listed();
    expect(await findOrCreateCustomer(ctx(), lead)).toEqual({
      customerId: "c-robin",
      created: false,
      matchedBy: "EMAIL",
    });
    expect(store.customers).toHaveLength(1);
    expect(robin).toMatchObject({
      name: "Robin Reyes",
      phone: "+13055550101",
      source: "import:Boat show",
      smsConsentAt: now,
      smsConsentSource: "contact_form",
    });
  });

  it("keeps a real name from the list, and an unsubscribe", async () => {
    const out = new Date("2026-09-01T00:00:00Z");
    const robin = listed({ name: "Robin R.", source: "news", marketingUnsubscribedAt: out });
    await findOrCreateCustomer(ctx(), lead);
    expect(robin).toMatchObject({ name: "Robin R.", phone: "+13055550101" });
    expect(robin.marketingUnsubscribedAt).toEqual(out);
  });

  it("only finds someone from a list who already has a trip or a lead", async () => {
    const robin = listed();
    store.dealings = ["c-robin"];
    await findOrCreateCustomer(ctx(), lead);
    expect(robin).toMatchObject({ name: "robin", phone: null, smsConsentAt: null });
  });

  it("lets the news form add someone, and never lift an unsubscribe", async () => {
    const news = {
      name: "",
      email: "sam@example.com",
      source: "news",
      marketingConsent: { given: true, source: "news form" },
    };
    const { customerId, created } = await findOrCreateCustomer(ctx(), news);
    expect(created).toBe(true);
    const sam = store.customers.find((c) => c.id === customerId)!;
    expect(sam).toMatchObject({
      name: "sam",
      source: "news",
      marketingConsentSource: "news form",
    });

    // Anyone can type an address: the news form leaves it alone, as a booking or a lead form does.
    const out = new Date("2026-12-01T00:00:00Z");
    sam.marketingUnsubscribedAt = out;
    const before = store.events.length;
    await findOrCreateCustomer(ctx(), { name: "Sam", email: "sam@example.com", source: "booking" });
    expect(await findOrCreateCustomer(ctx(), news)).toMatchObject({ customerId, created: false });
    expect(sam.marketingUnsubscribedAt).toEqual(out);
    expect(store.events).toHaveLength(before);
  });

  it("refuses a broker someone on the mailing list, as any guest of KOS's", async () => {
    const robin = listed();
    await expect(findOrCreateCustomer(ctx(broker), { ...lead, source: "staff" })).rejects.toThrow(
      "Already a KOS guest. Ask the team."
    );
    expect(robin).toMatchObject({ name: "robin", phone: null, brokerId: null });
    expect(store.customers).toHaveLength(1);
  });

  it("joins the list's record to a guest staff know by phone, unsubscribed as it was", async () => {
    const out = new Date("2026-09-01T00:00:00Z");
    listed({ marketingUnsubscribedAt: out, resendContactId: "rc_list" });
    const guest = seed({ id: "c-guest", name: "Robin", phone: "+13055550101" });
    expect(await findOrCreateCustomer(ctx(admin), { ...lead, source: "staff" })).toEqual({
      customerId: "c-guest",
      created: false,
      matchedBy: "PHONE",
    });
    expect(store.customers).toEqual([guest]);
    expect(guest).toMatchObject({
      name: "Robin",
      email: "robin@example.com",
      marketingUnsubscribedAt: out,
      resendContactId: "rc_list",
    });
    expect(store.events).toContainEqual(
      expect.objectContaining({
        customerId: "c-guest",
        type: "customer.list_record_joined",
        data: expect.objectContaining({ customerId: "c-robin", source: "import:Boat show" }),
      })
    );
    expect(store.picksMoved).toEqual([{ from: "c-robin", to: "c-guest" }]);
  });

  it("takes a public form for the guest its phone is, and joins nothing on its word", async () => {
    const robin = listed();
    const guest = seed({ id: "c-guest", name: "Robin", phone: "+13055550101" });
    expect(await findOrCreateCustomer(ctx(), lead)).toMatchObject({
      customerId: "c-guest",
      created: false,
      matchedBy: "PHONE",
    });
    // Typing an address proves nothing: staff see it on the lead, and add it.
    expect(guest.email).toBeNull();
    expect(guest.smsConsentAt).toEqual(now);
    expect(store.customers).toEqual([robin, guest]);
    expect(robin).toMatchObject({ name: "robin", phone: null });
  });

  it("stays with the list's record when the phone is nobody's, two guests', or one with an email", async () => {
    const robin = listed();
    seed({ id: "c-other", phone: "+13055550101", email: "dana@example.com" });
    expect(await findOrCreateCustomer(ctx(admin), lead)).toMatchObject({ customerId: "c-robin" });
    robin.phone = null;
    store.customers[1].email = null;
    seed({ id: "c-third", phone: "+13055550101" });
    expect(await findOrCreateCustomer(ctx(admin), lead)).toMatchObject({ customerId: "c-robin" });
    expect(store.customers).toHaveLength(3);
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

  it("a new login takes the name and phone the team typed on the record, and only blanks", async () => {
    const login = user({
      id: "u-1",
      email: "maria@example.com",
      name: "maria",
      firstName: null,
      lastName: null,
    });
    seed({
      id: "c-maria",
      email: "maria@example.com",
      name: "Maria de la Cruz",
      phone: "+13055551234",
    });
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(login).toMatchObject({
      firstName: "Maria",
      lastName: "de la Cruz",
      name: "Maria de la Cruz",
      phoneNumber: "+13055551234",
      phoneVerified: false,
    });
    expect(store.events.at(-1)).toMatchObject({
      type: "user.details_changed",
      customerId: "c-maria",
      subjectUserId: "u-1",
      summary: "Their login took its name and phone from this guest record",
    });

    // Signing in again changes nothing, and a name or number the login has is never replaced.
    const events = store.events.length;
    login.phoneNumber = "+13055559999";
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(login.phoneNumber).toBe("+13055559999");
    expect(store.events).toHaveLength(events);
  });

  it("a record named only after the email gives the login no name", async () => {
    const login = user({
      id: "u-1",
      email: "jsmith88@example.com",
      name: "jsmith88",
      firstName: null,
      lastName: null,
    });
    seed({ id: "c-j", email: "jsmith88@example.com", name: "jsmith88", userId: "u-1" });
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(login).toMatchObject({ firstName: null, lastName: null, phoneNumber: null });
    expect(store.events).toHaveLength(0);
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

  it("never makes a broker their own client: their guest record goes back to KOS", async () => {
    user({ id: "broker-1", email: "bo@broker.example" });
    const own = seed({ id: "c-own", email: "bo@broker.example", brokerId: "brk-1" });
    expect(await linkCustomerToUser(ctx(), { userId: "broker-1" })).toEqual({
      customerId: "c-own",
      linked: true,
    });
    expect(own).toMatchObject({ userId: "broker-1", brokerId: null });
    expect(store.events.at(-1)).toMatchObject({
      type: "customer.broker_set",
      customerId: "c-own",
      before: { brokerId: "brk-1" },
      after: { brokerId: null },
    });
    // Another broker's client who signs in stays that broker's.
    user({ id: "u-2", email: "guest@example.com" });
    const client = seed({ id: "c-client", email: "guest@example.com", brokerId: "brk-1" });
    await linkCustomerToUser(ctx(), { userId: "u-2" });
    expect(client).toMatchObject({ userId: "u-2", brokerId: "brk-1" });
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

  it("makes one of them when the address was only on the mailing list", async () => {
    user({ id: "u-1", email: "sam@example.com", phoneNumber: "+13055550199" });
    const sam = seed({
      id: "c-sam",
      email: "old@example.com",
      userId: "u-1",
      stripeCustomerId: "cus_A",
      marketingConsentAt: new Date("2026-05-01T00:00:00Z"),
      marketingConsentSource: "profile settings",
      resendContactId: "rc_old",
    });
    const out = new Date("2026-03-01T00:00:00Z");
    seed({
      id: "c-list",
      email: "sam@example.com",
      phone: "+13055550102",
      source: "import:Boat show",
      marketingUnsubscribedAt: out,
      resendContactId: "rc_list",
    });
    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(store.customers).toEqual([sam]);
    expect(sam).toMatchObject({
      email: "sam@example.com",
      phone: "+13055550102",
      // Said on the list's record, before the yes on their own: it stands all the same.
      marketingUnsubscribedAt: now,
      // Their own contact in Resend: the sync moves it to the new address.
      resendContactId: "rc_old",
    });
    expect(store.picksMoved).toEqual([{ from: "c-list", to: "c-sam" }]);
    expect(store.events.map((e) => e.type)).toEqual([
      "customer.list_record_joined",
      "customer.updated",
    ]);
    expect(store.events[0]).toMatchObject({
      customerId: "c-sam",
      summary: "Joined with their record on the mailing list, unsubscribed as they were there",
      data: { customerId: "c-list", marketingUnsubscribedAt: out.toISOString() },
    });
    await commit();
    expect(stripeEmail.update).toHaveBeenCalledTimes(1);

    await linkCustomerToUser(ctx(), { userId: "u-1" });
    expect(store.events).toHaveLength(2);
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
      "Marketing email: unsubscribed",
    ]);
  });

  it("unsubscribes someone with no yes on record, once", async () => {
    seed({ id: "c-1" });
    const no = {
      customerId: "c-1",
      kind: "MARKETING_EMAIL" as const,
      given: false,
      source: "staff:admin-1",
    };
    await recordConsent(ctx(admin), no);
    await recordConsent({ ...ctx(admin), now: new Date("2026-11-01T00:00:00Z") }, no);
    expect(store.customers[0].marketingUnsubscribedAt).toEqual(now);
    expect(store.events).toHaveLength(1);
  });

  it("lifts an unsubscribe only for the person's own act, never for staff or a form", async () => {
    const out = new Date("2026-09-01T00:00:00Z");
    const guest: Actor = { kind: "GUEST", userId: "u-1" };
    const yes = (actor: Actor, source: string) =>
      recordConsent(ctx(actor), {
        customerId: "c-1",
        kind: "MARKETING_EMAIL",
        given: true,
        source,
      });
    const person = seed({ id: "c-1", userId: "u-1", marketingUnsubscribedAt: out });
    await yes(admin, "staff:admin-1");
    await yes(admin, "news form");
    await yes(admin, "profile settings");
    await yes(ctx().actor, "import:Boat show");
    await yes(ctx().actor, "booking_form");
    await yes(guest, "contact_form");
    // The website's forms act as the system: whatever one says its source is, nobody is signed in.
    await yes(ctx().actor, "news form");
    await yes(ctx().actor, "profile settings");
    await yes(guest, "news form");
    expect(person).toMatchObject({ marketingUnsubscribedAt: out, marketingConsentAt: null });
    expect(store.events).toEqual([]);

    await yes(guest, "profile settings");
    expect(person).toMatchObject({
      marketingUnsubscribedAt: null,
      marketingConsentAt: now,
      marketingConsentSource: "profile settings",
    });
    expect(store.events).toEqual([
      expect.objectContaining({
        before: expect.objectContaining({ marketingUnsubscribedAt: out }),
      }),
    ]);
  });

  it("records the News switch over an old yes, and nothing over the News switch", async () => {
    const before = new Date("2026-01-01T00:00:00Z");
    const captainsGuest: Actor = { kind: "GUEST", userId: "captain-1" };
    const person = seed({
      id: "c-1",
      userId: "captain-1",
      marketingConsentAt: before,
      marketingConsentSource: "legacy:Crew",
    });
    const yes = (actor: Actor, source: string) =>
      recordConsent(ctx(actor), {
        customerId: "c-1",
        kind: "MARKETING_EMAIL",
        given: true,
        source,
      });
    // Staff and the news form add nothing to a yes already there.
    await yes(admin, "staff:admin-1");
    await yes(systemActor("news-form"), "news form");
    expect(person.marketingConsentSource).toBe("legacy:Crew");
    await yes(captainsGuest, "profile settings");
    expect(person).toMatchObject({
      marketingConsentAt: now,
      marketingConsentSource: "profile settings",
    });
    await yes(systemActor("news-form"), "news form");
    await yes(captainsGuest, "profile settings");
    expect(person.marketingConsentSource).toBe("profile settings");
    expect(store.events).toHaveLength(1);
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

  it("lets the Marketing level change marketing email, never texts", async () => {
    const marketing: Actor = { kind: "STAFF", userId: "marketing-1", roles: ["marketing"] };
    seed({ id: "c-1", smsConsentAt: now, smsConsentSource: "booking_form" });
    await recordConsent(ctx(marketing), {
      customerId: "c-1",
      kind: "MARKETING_EMAIL",
      given: true,
      source: "import:Boat show: Signed up at our booth (agreed Mar 2026)",
    });
    await recordConsent(ctx(marketing), {
      customerId: "c-1",
      kind: "MARKETING_EMAIL",
      given: false,
      source: "staff:marketing-1",
    });
    expect(store.customers[0]).toMatchObject({
      marketingConsentAt: now,
      marketingUnsubscribedAt: now,
    });
    for (const given of [true, false]) {
      await expect(
        recordConsent(ctx(marketing), { customerId: "c-1", kind: "SMS", given, source: "x" })
      ).rejects.toMatchObject({ status: 403 });
    }
    expect(store.customers[0]).toMatchObject({
      smsConsentAt: now,
      smsConsentSource: "booking_form",
    });
    // Offers by text they can turn off for someone, never on: nor can an admin.
    Object.assign(store.customers[0], {
      marketingSmsConsentAt: now,
      marketingSmsConsentSource: "website:home",
      marketingSmsConsentPhone: "+13055551234",
    });
    const offers = { customerId: "c-1", kind: "SMS_MARKETING" as const, source: "staff:x" };
    for (const actor of [marketing, admin]) {
      await expect(recordConsent(ctx(actor), { ...offers, given: true })).rejects.toThrow(
        "Only the customer can sign up for marketing SMS."
      );
    }
    await recordConsent(ctx(marketing), { ...offers, given: false });
    expect(store.customers[0]).toMatchObject({
      marketingSmsConsentAt: null,
      marketingSmsConsentSource: null,
      marketingSmsConsentPhone: null,
      smsConsentAt: now,
    });
    // Finance has neither customer:edit nor marketing:send.
    const finance: Actor = { kind: "STAFF", userId: "finance-1", roles: ["finance"] };
    await expect(
      recordConsent(ctx(finance), {
        customerId: "c-1",
        kind: "MARKETING_EMAIL",
        given: true,
        source: "x",
      })
    ).rejects.toBeInstanceOf(AccessDenied);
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

  it("takes back a yes to texts with the number it was for, not when only its spelling changes", async () => {
    const maria = seed({
      id: "c-1",
      phone: "+13055551234",
      smsConsentAt: now,
      smsConsentSource: "booking_form",
      marketingSmsConsentAt: now,
      marketingSmsConsentSource: "website:home",
      marketingSmsConsentPhone: "+13055551234",
    });
    const save = (phone: string) =>
      updateCustomerDetails(ctx(admin), { customerId: "c-1", patch: { phone } });
    maria.phone = "305-555-1234";
    await save("+1 305 555 1234");
    expect(maria).toMatchObject({ smsConsentAt: now, marketingSmsConsentAt: now });
    await save("786 555 0000");
    expect(maria).toMatchObject({
      phone: "+17865550000",
      smsConsentAt: null,
      smsConsentSource: null,
      marketingSmsConsentAt: null,
      marketingSmsConsentPhone: null,
    });
    expect(store.events.at(-1)).toMatchObject({
      before: { phone: "+13055551234", smsConsentAt: now, marketingSmsConsentAt: now },
      after: { phone: "+17865550000", smsConsentAt: null, marketingSmsConsentAt: null },
    });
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

describe("updateCustomerDetails with an email from the mailing list", () => {
  const list = (over: Partial<CustomerRow> = {}) =>
    seed({ id: "c-list", name: "dana", email: "dana@example.com", source: "added", ...over });
  /** With staff's yes that the list's record is this guest, unless a test says otherwise. */
  const setEmail = (actor: Actor = admin, samePersonAs: string | undefined = "c-list") =>
    updateCustomerDetails(ctx(actor), {
      customerId: "c-guest",
      patch: { email: "dana@example.com" },
      samePersonAs,
    });

  it("asks first, and saves nothing until staff say it's the same person", async () => {
    const out = new Date("2026-06-01T00:00:00Z");
    const listed = list({ name: "Sam", marketingUnsubscribedAt: out });
    const guest = seed({ id: "c-guest", name: "Dana Diaz", email: "dana.d@example.com" });
    // A yes about somebody else is no yes about this one.
    for (const yes of ["", "c-other"]) {
      await expect(setEmail(admin, yes)).rejects.toMatchObject({
        name: "SamePersonQuestion",
        message: "Not saved. Sam is on the mailing list with that email.",
        listed: { id: "c-list", name: "Sam", email: "dana@example.com", unsubscribed: true },
      });
    }
    expect(store.customers).toEqual([listed, guest]);
    expect(guest).toMatchObject({ email: "dana.d@example.com", marketingUnsubscribedAt: null });
    expect(listed.marketingUnsubscribedAt).toEqual(out);
    expect(store.events).toEqual([]);
  });

  it("keeps the joined address, and what it said, in the guest's Activity", async () => {
    const out = new Date("2026-06-01T00:00:00Z");
    list({ marketingUnsubscribedAt: out });
    seed({ id: "c-guest", phone: "+13055550103" });
    await setEmail();
    expect(store.events[0]).toMatchObject({
      type: "customer.list_record_joined",
      data: {
        customerId: "c-list",
        email: "dana@example.com",
        marketingUnsubscribedAt: out.toISOString(),
      },
    });
  });

  it("makes one guest of the two, and brings the list's yes along", async () => {
    const yes = new Date("2026-06-01T00:00:00Z");
    list({
      source: "news",
      marketingConsentAt: yes,
      marketingConsentSource: "news form",
      notes: "Met at the show",
    });
    const guest = seed({ id: "c-guest", name: "Dana Diaz", phone: "+13055550103", notes: "VIP" });
    await setEmail();
    expect(store.customers).toEqual([guest]);
    expect(store.picksMoved).toEqual([{ from: "c-list", to: "c-guest" }]);
    expect(guest).toMatchObject({
      name: "Dana Diaz",
      email: "dana@example.com",
      phone: "+13055550103",
      notes: "VIP",
      marketingConsentAt: yes,
      marketingConsentSource: "news form",
      marketingUnsubscribedAt: null,
    });
    expect(store.events.map((e) => e.type)).toEqual([
      "customer.list_record_joined",
      "customer.updated",
    ]);
  });

  it("keeps an unsubscribe on either record", async () => {
    const out = new Date("2026-06-01T00:00:00Z");
    list({ marketingUnsubscribedAt: out });
    const guest = seed({ id: "c-guest", phone: "+13055550103" });
    await setEmail();
    expect(guest.marketingUnsubscribedAt).toEqual(out);

    Object.assign(guest, { email: null });
    list({ marketingConsentAt: now, marketingConsentSource: "news form" });
    await setEmail();
    expect(guest).toMatchObject({ marketingUnsubscribedAt: out, marketingConsentAt: null });
  });

  it("still refuses an address with anything of its own on it", async () => {
    const taken = async (over: Partial<CustomerRow>, history: "dealings" | "messaged" | null) => {
      store.customers = [];
      store.dealings = [];
      store.messaged = [];
      list(over);
      seed({ id: "c-guest", phone: "+13055550103" });
      if (history) store[history] = ["c-list"];
      await expect(setEmail()).rejects.toThrow("Another customer already has that email.");
      expect(store.customers).toHaveLength(2);
    };
    await taken({}, "dealings");
    await taken({}, "messaged");
    await taken({ userId: "u-9" }, null);
    await taken({ brokerId: "brk-1" }, null);
    await taken({ smsConsentAt: now }, null);
    await taken({ smsOptedOutAt: now }, null);
    await taken({ source: "booking" }, null);
    expect(store.events).toEqual([]);
  });

  it("gives a broker nobody from KOS's list", async () => {
    list();
    const guest = seed({ id: "c-guest", phone: "+13055550103", brokerId: "brk-1" });
    await expect(setEmail(broker)).rejects.toThrow("Already a KOS guest. Ask the team.");
    expect(store.customers).toHaveLength(2);
    expect(guest.email).toBeNull();
  });
});

describe("updateCustomerDetails by a broker", () => {
  const rename = (customerId: string) =>
    updateCustomerDetails(ctx(broker), { customerId, patch: { name: "Renamed" } });
  const team = "Only the KOS team can change this guest.";

  it("changes their own client", async () => {
    const mine = seed({ id: "c-mine", brokerId: "brk-1" });
    await rename("c-mine");
    expect(mine.name).toBe("Renamed");
  });

  it("refuses a phone that is anyone's but their own clients'", async () => {
    const mine = seed({ id: "c-mine", brokerId: "brk-1" });
    seed({ id: "c-kos", phone: "+13055550100" });
    seed({ id: "c-sibling", brokerId: "brk-1", phone: "+13055550199" });
    const phone = (p: string) =>
      updateCustomerDetails(ctx(broker), { customerId: "c-mine", patch: { phone: p } });
    await expect(phone("(305) 555-0100")).rejects.toThrow("Already a KOS guest. Ask the team.");
    expect(mine.phone).toBeNull();
    await phone("(305) 555-0199");
    expect(mine.phone).toBe("+13055550199");
  });

  it("refuses an email that is another guest's or a login's", async () => {
    const mine = seed({ id: "c-mine", brokerId: "brk-1" });
    seed({ id: "c-kos", email: "kos@example.com" });
    user({ id: "u-staff", email: "jo@kos.example", emailVerified: false });
    const email = (e: string) =>
      updateCustomerDetails(ctx(broker), { customerId: "c-mine", patch: { email: e } });
    for (const taken of ["kos@example.com", "jo@kos.example"]) {
      await expect(email(taken)).rejects.toThrow("Already a KOS guest. Ask the team.");
    }
    expect(mine.email).toBeNull();
    await email("fresh@example.com");
    expect(mine.email).toBe("fresh@example.com");
  });

  it("finds no KOS guest or other broker's client, and leaves a client with a login to the team", async () => {
    seed({ id: "c-kos" });
    seed({ id: "c-other", brokerId: "brk-2" });
    seed({ id: "c-login", userId: "u-1", brokerId: "brk-1" });
    for (const id of ["c-kos", "c-other", "c-missing"]) {
      await expect(rename(id)).rejects.toMatchObject({
        message: "That customer doesn't exist.",
        status: 404,
      });
    }
    await expect(rename("c-login")).rejects.toThrow(team);
    expect(store.customers.every((c) => c.name === "Guest")).toBe(true);
  });
});

describe("addClient", () => {
  it("makes a guest of the broker's own, logged as their client", async () => {
    const made = await addClient(ctx(broker), {
      name: "Maria Lopez",
      email: "Maria@Example.com",
      phone: "(305) 555-1234",
    });
    expect(made.created).toBe(true);
    expect(store.customers.find((c) => c.id === made.customerId)).toMatchObject({
      email: "maria@example.com",
      phone: "+13055551234",
      brokerId: "brk-1",
      source: "staff",
    });
    expect(store.events).toEqual([
      expect.objectContaining({ type: "customer.broker_set", summary: "Client of Bo Broker" }),
    ]);
  });

  it("refuses anyone else's email or phone, and makes nothing", async () => {
    seed({ id: "c-kos", email: "kos@example.com" });
    seed({ id: "c-other", phone: "+13055550000", brokerId: "brk-2" });
    for (const contact of [{ email: "kos@example.com" }, { phone: "305-555-0000" }]) {
      await expect(
        addClient(ctx(broker), { name: "Someone", email: null, phone: null, ...contact })
      ).rejects.toThrow("Already a KOS guest");
    }
    expect(store.customers).toHaveLength(2);
  });

  it("is a working broker's: not a retired one's or a login with no record, nor an admin's", async () => {
    const retired: Actor = { kind: "STAFF", userId: "broker-3", roles: ["broker"] };
    const noRecord: Actor = { kind: "STAFF", userId: "broker-9", roles: ["broker"] };
    for (const who of [retired, noRecord]) {
      await expect(
        addClient(ctx(who), { name: "Someone", email: null, phone: null })
      ).rejects.toThrow("Only the KOS team can do that.");
    }
    await expect(
      addClient(ctx(admin), { name: "Someone", email: null, phone: null })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(store.customers).toEqual([]);
  });
});

describe("setClientBroker", () => {
  const founder: Actor = { kind: "STAFF", userId: "founder-1", roles: ["admin", "superadmin"] };

  it("moves a client to a working broker, or unlinks them, logged before and after", async () => {
    const client = seed({ id: "c-1", brokerId: "brk-1" });
    expect(await setClientBroker(ctx(founder), { customerId: "c-1", brokerId: "brk-2" })).toEqual({
      changed: true,
    });
    expect(client.brokerId).toBe("brk-2");
    await setClientBroker(ctx(founder), { customerId: "c-1", brokerId: null });
    expect(client.brokerId).toBeNull();
    expect(store.events.map((e) => [e.summary, e.before, e.after])).toEqual([
      ["Client of Cy Broker, moved from Bo Broker", { brokerId: "brk-1" }, { brokerId: "brk-2" }],
      ["KOS's guest, no longer Cy Broker's client", { brokerId: "brk-2" }, { brokerId: null }],
    ]);
    expect(await setClientBroker(ctx(founder), { customerId: "c-1", brokerId: null })).toEqual({
      changed: false,
    });
    expect(store.events).toHaveLength(2);
  });

  it("is a super admin's, to a broker who takes clients and isn't the guest", async () => {
    seed({ id: "c-1" });
    seed({ id: "c-self", userId: "broker-2" });
    await expect(
      setClientBroker(ctx(admin), { customerId: "c-1", brokerId: "brk-1" })
    ).rejects.toThrow("Only a super admin can move a client to another broker.");
    await expect(
      setClientBroker(ctx(founder), { customerId: "c-1", brokerId: "brk-3" })
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      setClientBroker(ctx(founder), { customerId: "c-self", brokerId: "brk-2" })
    ).rejects.toThrow("A broker can't be their own client.");
    expect(store.customers.every((c) => c.brokerId === null)).toBe(true);
    expect(store.events).toEqual([]);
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
  it("unsubscribes the customer, but not over their own newer yes", async () => {
    seed({
      id: "c-1",
      email: "a@example.com",
      marketingConsentAt: new Date("2026-10-01"),
      marketingConsentSource: "profile settings",
    });
    await recordMarketingUnsubscribe(ctx(), { email: "A@example.com", at: new Date("2026-09-01") });
    expect(store.customers[0].marketingUnsubscribedAt).toBeNull();
    await recordMarketingUnsubscribe(ctx(), { email: "a@example.com", at: new Date("2026-10-05") });
    expect(store.customers[0].marketingUnsubscribedAt).toEqual(new Date("2026-10-05"));
    await recordMarketingUnsubscribe(ctx(), { email: "a@example.com", at: new Date("2026-10-06") });
    expect(store.events).toHaveLength(1);
    await recordMarketingUnsubscribe(ctx(), { email: "nobody@example.com", at: now });
  });

  it("wins over a newer yes that wasn't their own act, and over none at all", async () => {
    const person = seed({
      id: "c-1",
      email: "a@example.com",
      marketingConsentAt: new Date("2026-10-01"),
      marketingConsentSource: "import:Boat show",
    });
    await recordMarketingUnsubscribe(ctx(), { email: "a@example.com", at: new Date("2026-09-01") });
    // From now, so it is newer than the import's yes.
    expect(person.marketingUnsubscribedAt).toEqual(now);

    const quiet = seed({ id: "c-2", email: "b@example.com" });
    const at = new Date("2026-10-05");
    await recordMarketingUnsubscribe(ctx(), { email: "b@example.com", at });
    expect(quiet.marketingUnsubscribedAt).toEqual(at);
  });

  const synced = new Date("2026-10-10T00:00:00Z");
  const subscriber = (over: Partial<CustomerRow> = {}) =>
    seed({
      id: "c-1",
      email: "a@example.com",
      marketingConsentAt: new Date("2026-10-01"),
      marketingConsentSource: "x",
      resendContactId: "rc_1",
      resendSyncedAt: synced,
      ...over,
    });
  const at = new Date("2026-10-20T00:00:00Z");

  it("counts an unsubscribe Resend already holds as synced, when nothing else waits", async () => {
    subscriber();
    await recordMarketingUnsubscribe(ctx(), {
      email: "a@example.com",
      at,
      inResend: { contactId: "rc_1", deleted: false },
    });
    expect(store.customers[0]).toMatchObject({
      marketingUnsubscribedAt: at,
      resendSyncedAt: now,
      resendContactId: "rc_1",
    });
    expect(store.events[0]).toMatchObject({ data: { source: "resend" } });
  });

  it("forgets a contact deleted in Resend, synced", async () => {
    subscriber();
    await recordMarketingUnsubscribe(ctx(), {
      email: "a@example.com",
      at,
      inResend: { contactId: "rc_1", deleted: true },
    });
    expect(store.customers[0]).toMatchObject({
      marketingUnsubscribedAt: at,
      resendSyncedAt: now,
      resendContactId: null,
    });
  });

  it("leaves it for the sync when something else waits, or it's another contact", async () => {
    // A name change still waiting for Resend.
    subscriber({ resendSyncedAt: null });
    await recordMarketingUnsubscribe(ctx(), {
      email: "a@example.com",
      at,
      inResend: { contactId: "rc_1", deleted: false },
    });
    expect(store.customers[0]).toMatchObject({ marketingUnsubscribedAt: at, resendSyncedAt: null });

    // Resend unsubscribed a contact that isn't the one KOS synced: KOS's own still has to be told.
    store.customers = [];
    subscriber({ resendContactId: "rc_2" });
    await recordMarketingUnsubscribe(ctx(), {
      email: "a@example.com",
      at,
      inResend: { contactId: "rc_1", deleted: false },
    });
    // Not marked synced: updateCustomer queues the row for the sync on a consent change (the
    // fake here leaves resend_synced_at as it was).
    expect(store.customers[0]).toMatchObject({
      marketingUnsubscribedAt: at,
      resendSyncedAt: synced,
    });
    expect(store.customers[0].resendContactId).toBe("rc_2");
  });

  it("leaves an unsubscribe from before KOS's last push for the sync", async () => {
    // KOS pushed "subscribed" at `synced`, after (or just around) the click: Resend may have
    // the person subscribed again, so the next sync tells it.
    for (const clicked of [new Date("2026-10-09T00:00:00Z"), new Date(synced.getTime() + 30_000)]) {
      store.customers = [];
      store.events = [];
      subscriber();
      await recordMarketingUnsubscribe(ctx(), {
        email: "a@example.com",
        at: clicked,
        inResend: { contactId: "rc_1", deleted: false },
      });
      // The fake leaves resend_synced_at as it was; updateCustomer's consent change nulls it.
      expect(store.customers[0]).toMatchObject({
        marketingUnsubscribedAt: clicked,
        resendSyncedAt: synced,
        resendContactId: "rc_1",
      });
    }
  });

  it("records a bounce with its own source", async () => {
    subscriber();
    await recordMarketingUnsubscribe(ctx(), { email: "a@example.com", at, bounced: true });
    expect(store.customers[0].marketingUnsubscribedAt).toEqual(at);
    expect(store.events).toEqual([
      expect.objectContaining({
        summary: "Marketing email: unsubscribed, their address bounced",
        data: { kind: "MARKETING_EMAIL", given: false, source: "resend:bounced" },
      }),
    ]);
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

describe("nameCustomerFromAccount", () => {
  const guest = { kind: "GUEST", userId: "u-1" } as const;
  const said = { userId: "u-1", name: "Jane Smith", email: "jsmith88@example.com" };

  it("names a customer still called by the start of their email", async () => {
    seed({ id: "c-1", name: "jsmith88", email: said.email, userId: "u-1" });
    expect(await nameCustomerFromAccount(ctx(guest), said)).toBe(true);
    expect(store.customers[0].name).toBe("Jane Smith");
    expect(store.events).toHaveLength(1);
  });

  it("leaves a name the team typed, and a guest with no customer yet", async () => {
    expect(await nameCustomerFromAccount(ctx(guest), said)).toBe(false);
    seed({ id: "c-1", name: "Jane S. (VIP)", email: said.email, userId: "u-1" });
    expect(await nameCustomerFromAccount(ctx(guest), said)).toBe(false);
    expect(store.customers[0].name).toBe("Jane S. (VIP)");
  });

  it("takes no stand-in for a name, and no other guest's word", async () => {
    seed({ id: "c-1", name: "jsmith88", email: said.email, userId: "u-1" });
    expect(await nameCustomerFromAccount(ctx(guest), { ...said, name: "JSmith88" })).toBe(false);
    await expect(
      nameCustomerFromAccount(ctx({ kind: "GUEST", userId: "u-2" }), said)
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(store.customers[0].name).toBe("jsmith88");
  });
});

describe("phoneCustomerFromAccount", () => {
  const guest = { kind: "GUEST", userId: "u-1" } as const;
  const account = (phoneNumber: string | null) =>
    user({ id: "u-1", email: "jane@example.com", phoneNumber });

  it("gives a customer with no phone the one on their account, as it's stored", async () => {
    const customer = seed({ id: "c-1", email: "jane@example.com", userId: "u-1" });
    account("(305) 555-0100");
    const after = await phoneCustomerFromAccount(ctx(guest), { userId: "u-1", customer });
    expect(after.phone).toBe("+13055550100");
    expect(store.customers[0].phone).toBe("+13055550100");
    expect(store.events).toHaveLength(1);
  });

  it("never replaces a phone the record already has", async () => {
    const customer = seed({ id: "c-1", phone: "+13055550199", userId: "u-1" });
    account("+13055550100");
    const after = await phoneCustomerFromAccount(ctx(guest), { userId: "u-1", customer });
    expect(after.phone).toBe("+13055550199");
    expect(store.events).toHaveLength(0);
  });

  it("changes nothing for an account with no phone, or a record that isn't theirs", async () => {
    const mine = seed({ id: "c-1", userId: "u-1" });
    account(null);
    expect(
      (await phoneCustomerFromAccount(ctx(guest), { userId: "u-1", customer: mine })).phone
    ).toBe(null);
    store.users[0].phoneNumber = "+13055550100";
    const theirs = seed({ id: "c-2", userId: "u-2" });
    expect(
      (await phoneCustomerFromAccount(ctx(guest), { userId: "u-1", customer: theirs })).phone
    ).toBe(null);
    await expect(
      phoneCustomerFromAccount(ctx({ kind: "GUEST", userId: "u-2" }), {
        userId: "u-1",
        customer: mine,
      })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(store.events).toHaveLength(0);
  });
});
