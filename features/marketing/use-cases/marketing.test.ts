import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { CustomerRow, NewCustomer } from "@/features/customers/customer.types";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import type { ReviewedCampaign } from "../domain/campaign-review";

/**
 * The marketing use cases against an in-memory customer and campaign table.
 * The customers feature's own use cases (recordConsent,
 * recordMarketingUnsubscribe) run for real on the same fake.
 */
const store = vi.hoisted(() => ({
  customers: [] as CustomerRow[],
  campaigns: [] as {
    id: string;
    status: string;
    resendBroadcastId: string | null;
    offerId?: string | null;
    name?: string;
    subject?: string;
  }[],
  events: [] as Record<string, unknown>[],
  locks: [] as string[],
  nextId: 1,
  whyNot: null as string | null,
  /** Addresses the rule would leave out: a captain's login, say. */
  leftOut: [] as string[],
}));

vi.mock("@/features/customers/queries/customers.reads", () => ({
  findCustomerByEmail: async (_q: unknown, email: string) =>
    store.customers.find((c) => c.email === email.trim().toLowerCase()) ?? null,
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
  },
  updateCustomer: async (_tx: unknown, id: string, patch: Partial<NewCustomer>) => {
    Object.assign(store.customers.find((c) => c.id === id)!, patch);
  },
}));

vi.mock("@/features/customers/queries/mailing-list.writes", () => ({
  lockEmails: async (_tx: unknown, emails: string[]) => {
    store.locks.push(...emails.map((email) => `email:${email}`));
  },
  insertNewByEmail: async (_tx: unknown, rows: (NewCustomer & { email: string })[]) => {
    const created = rows
      .filter((row) => !store.customers.some((c) => c.email === row.email))
      .map((row) =>
        blankCustomer({ ...row, id: `cust-${store.nextId++}` } as Partial<CustomerRow>)
      );
    store.customers.push(...created);
    return created.map(({ id, email }) => ({ id, email }));
  },
  lockCustomersByEmail: async (_tx: unknown, emails: string[]) =>
    store.customers.filter((c) => c.email !== null && emails.includes(c.email)),
}));

vi.mock("../queries/contacts.reads", () => ({
  marketingStanding: async () => ({ whyNot: store.whyNot, worksWithKos: false }),
  leftOutByEmail: async (_q: unknown, emails: string[]) =>
    new Set(
      emails.filter(
        (email) => store.leftOut.includes(email) && !store.customers.some((c) => c.email === email)
      )
    ),
}));

vi.mock("@/features/history/log", () => ({
  logEvent: async (_ctx: unknown, e: Record<string, unknown>) => {
    store.events.push(e);
    return `event-${store.events.length}`;
  },
}));

vi.mock("../queries/campaigns.reads", () => ({
  getCampaign: async (_q: unknown, id: string) => store.campaigns.find((c) => c.id === id) ?? null,
}));

vi.mock("../queries/campaigns.writes", () => ({
  claimSend: async (_tx: unknown, id: string) => {
    const c = store.campaigns.find((x) => x.id === id);
    if (!c || c.status !== "DRAFT") return false;
    c.status = "SENT";
    return true;
  },
  releaseClaim: async (_tx: unknown, id: string) => {
    const c = store.campaigns.find((x) => x.id === id);
    if (!c || c.resendBroadcastId) return false;
    c.status = "DRAFT";
    return true;
  },
  unschedule: async (_tx: unknown, id: string, broadcastId: string) => {
    const c = store.campaigns.find((x) => x.id === id);
    if (!c || c.status !== "SCHEDULED" || c.resendBroadcastId !== broadcastId) return false;
    c.status = "DRAFT";
    return true;
  },
}));

const { recordConsent } = await import("@/features/customers/use-cases");
const {
  addToMailingList,
  importContacts,
  recordOffLists,
  recordResendSync,
  recordResendUnsubscribes,
  claimCampaignSend,
  unscheduleCampaign,
} = await import("./index");

const now = new Date("2026-10-22T15:00:00.000Z");
const tx = { name: "tx" } as unknown as Tx;
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };
/** The Marketing staff level: marketing:send, no customer:edit. */
const marketing: Actor = { kind: "STAFF", userId: "marketing-1", roles: ["marketing"] };
const ctx = (actor: Actor = admin): Ctx => ({ tx, actor, now, after: () => {} });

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

beforeEach(() => {
  store.customers = [];
  store.campaigns = [];
  store.events = [];
  store.locks = [];
  store.nextId = 1;
  store.whyNot = null;
  store.leftOut = [];
});

const listOf = (
  ...people: { email: string; firstName?: string | null; lastName?: string | null }[]
) => people.map((p) => ({ firstName: null, lastName: null, ...p }));
const boatShow = (...people: Parameters<typeof listOf>) => ({
  mode: "ADD" as const,
  list: "Boat show",
  people: listOf(...people),
});
const doNotEmail = (...people: Parameters<typeof listOf>) => ({
  mode: "OPT_OUT" as const,
  list: "Asked to stop",
  people: listOf(...people),
});

/** A past guest who agreed to texts, and a lead: neither has said anything about marketing email. */
const seedKnown = () => ({
  guest: seed({
    id: "c-guest",
    name: "Robin Guest",
    email: "robin@guests.test",
    phone: "+15555550123",
    source: "booking",
    smsConsentAt: new Date("2026-05-01"),
    smsConsentSource: "booking_form",
  }),
  lead: seed({ id: "c-lead", email: "dana@guests.test", source: "inquiry" }),
  out: seed({
    id: "c-out",
    email: "out@guests.test",
    marketingConsentAt: new Date("2026-01-01"),
    marketingConsentSource: "legacy:QuickBooks",
    marketingUnsubscribedAt: new Date("2026-02-01"),
  }),
});

describe("importContacts, adding people", () => {
  it("makes each new person a customer on that list, with no login and no made-up yes", async () => {
    const out = await importContacts(
      ctx(marketing),
      boatShow(
        { email: "sam@guests.test", firstName: "Sam", lastName: "Reef" },
        { email: "jsmith88@guests.test" }
      )
    );
    expect(out).toEqual({ changed: 2, unchanged: 0, leftOut: 0 });
    expect(store.customers).toEqual([
      expect.objectContaining({
        name: "Sam Reef",
        email: "sam@guests.test",
        source: "import:Boat show",
        userId: null,
        marketingConsentAt: null,
        marketingConsentSource: null,
        marketingUnsubscribedAt: null,
        smsConsentAt: null,
        resendSyncedAt: null,
      }),
      expect.objectContaining({ name: "jsmith88" }),
    ]);
    // The lock a booking takes too, so the two can't both create one person.
    expect(store.locks).toEqual(["email:sam@guests.test", "email:jsmith88@guests.test"]);
  });

  it("leaves everyone already in KOS exactly as they were, an unsubscribe above all", async () => {
    seedKnown();
    const before = structuredClone(store.customers);
    const out = await importContacts(
      ctx(marketing),
      boatShow(
        { email: "robin@guests.test", firstName: "Someone", lastName: "Else" },
        { email: "dana@guests.test" },
        { email: "out@guests.test" },
        { email: "sam@guests.test" }
      )
    );
    expect(out).toEqual({ changed: 1, unchanged: 3, leftOut: 0 });
    expect(store.customers.slice(0, 3)).toEqual(before);
  });

  it("changes nothing, and logs nothing, for the same file again", async () => {
    const file = boatShow({ email: "sam@guests.test" }, { email: "dana@guests.test" });
    await importContacts(ctx(), file);
    const after = structuredClone(store.customers);
    store.events = [];
    expect(await importContacts(ctx(), file)).toEqual({ changed: 0, unchanged: 2, leftOut: 0 });
    expect(store.customers).toEqual(after);
    expect(store.events).toEqual([]);
  });

  it("doesn't add a captain or a staff member, and says how many it left out", async () => {
    store.leftOut = ["captain@kos.test", "dana@guests.test"];
    seed({ id: "c-dana", email: "dana@guests.test" });
    const out = await importContacts(
      ctx(marketing),
      boatShow(
        { email: "sam@guests.test" },
        { email: "captain@kos.test" },
        { email: "dana@guests.test" }
      )
    );
    expect(out).toEqual({ changed: 1, unchanged: 1, leftOut: 1 });
    expect(store.customers.map((c) => c.email)).toEqual(["dana@guests.test", "sam@guests.test"]);
    expect(store.events).toEqual([
      expect.objectContaining({ data: { list: "import:Boat show", added: 1 } }),
    ]);
  });

  it("logs how many and which list on the staff member, never an address", async () => {
    await importContacts(
      ctx(marketing),
      boatShow({ email: "sam@guests.test" }, { email: "dana@guests.test" })
    );
    expect(store.events).toEqual([
      {
        subjectUserId: "marketing-1",
        type: EVENT_TYPES.LIST_PEOPLE_ADDED,
        summary: "Added 2 to the mailing list from a file: Boat show",
        data: { list: "import:Boat show", added: 2 },
      },
    ]);
    expect(JSON.stringify(store.events)).not.toContain("@");
  });

  it("needs marketing:send, and a staff member", async () => {
    const file = boatShow({ email: "sam@guests.test" });
    for (const actor of [broker, systemActor("test")]) {
      await expect(importContacts(ctx(actor), file)).rejects.toBeInstanceOf(AccessDenied);
    }
    expect(store.customers).toEqual([]);
  });
});

describe("importContacts, people who asked not to be emailed", () => {
  it("unsubscribes the ones in KOS and keeps the new ones as unsubscribed", async () => {
    const { guest, out: already } = seedKnown();
    const out = await importContacts(
      ctx(marketing),
      doNotEmail(
        { email: "robin@guests.test" },
        { email: "out@guests.test" },
        { email: "sam@guests.test", firstName: "Sam" }
      )
    );
    expect(out).toEqual({ changed: 2, unchanged: 1, leftOut: 0 });
    // Only marketing email changed: their name, their list and their texts are as they were.
    expect(guest).toMatchObject({
      name: "Robin Guest",
      source: "booking",
      marketingUnsubscribedAt: now,
      smsConsentAt: new Date("2026-05-01"),
      smsConsentSource: "booking_form",
      smsOptedOutAt: null,
    });
    expect(already.marketingUnsubscribedAt).toEqual(new Date("2026-02-01"));
    expect(store.customers.at(-1)).toMatchObject({
      name: "Sam",
      email: "sam@guests.test",
      source: "import:Asked to stop",
      marketingUnsubscribedAt: now,
    });
    expect(store.events.map((e) => [e.customerId, e.summary])).toEqual([
      ["c-guest", "Marketing email: unsubscribed"],
      ["cust-1", "Marketing email: unsubscribed"],
    ]);
  });

  it("keeps the unsubscribe of someone who works with KOS too", async () => {
    store.leftOut = ["captain@kos.test"];
    const out = await importContacts(ctx(marketing), doNotEmail({ email: "captain@kos.test" }));
    expect(out).toEqual({ changed: 1, unchanged: 0, leftOut: 0 });
    expect(store.customers[0].marketingUnsubscribedAt).toEqual(now);
  });

  it("holds against a list that has them later", async () => {
    await importContacts(ctx(), doNotEmail({ email: "sam@guests.test" }));
    const out = await importContacts(ctx(), boatShow({ email: "sam@guests.test" }));
    expect(out).toEqual({ changed: 0, unchanged: 1, leftOut: 0 });
    expect(store.customers).toEqual([
      expect.objectContaining({ marketingUnsubscribedAt: now, source: "import:Asked to stop" }),
    ]);
  });

  it("changes nothing the second time", async () => {
    await importContacts(ctx(), doNotEmail({ email: "sam@guests.test" }));
    store.events = [];
    expect(await importContacts(ctx(), doNotEmail({ email: "sam@guests.test" }))).toEqual({
      changed: 0,
      unchanged: 1,
      leftOut: 0,
    });
    expect(store.events).toEqual([]);
  });
});

describe("addToMailingList", () => {
  const sam = { email: "sam@guests.test", name: "Sam Reef" };

  it("puts someone new on the list, with it in their history", async () => {
    expect(await addToMailingList(ctx(marketing), sam)).toEqual({ result: "ADDED" });
    expect(store.customers).toEqual([
      expect.objectContaining({
        name: "Sam Reef",
        email: "sam@guests.test",
        source: "added",
        userId: null,
        marketingConsentAt: null,
      }),
    ]);
    expect(store.events).toEqual([
      expect.objectContaining({ customerId: "cust-1", type: EVENT_TYPES.LIST_PEOPLE_ADDED }),
    ]);
  });

  it("changes nothing for someone already in KOS, and says where they stand", async () => {
    seedKnown();
    const before = structuredClone(store.customers);
    const add = (email: string) => addToMailingList(ctx(marketing), { email, name: "Someone" });
    expect(await add("robin@guests.test")).toEqual({ result: "ALREADY_ON" });
    expect(await add("out@guests.test")).toEqual({
      result: "UNSUBSCRIBED",
      at: new Date("2026-02-01"),
    });
    store.whyNot = "BROKERS_CLIENT";
    expect(await add("dana@guests.test")).toEqual({
      result: "LEFT_OUT",
      whyNot: "BROKERS_CLIENT",
    });
    expect(store.customers).toEqual(before);
    expect(store.events).toEqual([]);
  });

  it("refuses a new address the rule leaves out, so nothing of it is saved", async () => {
    store.whyNot = "WORKS_WITH_KOS";
    // Thrown inside the use case, so its transaction takes the new row back.
    await expect(addToMailingList(ctx(marketing), sam)).rejects.toThrow(
      /^This contact works with KOS/
    );
    expect(store.events).toEqual([]);
  });

  it("needs marketing:send", async () => {
    await expect(addToMailingList(ctx(broker), sam)).rejects.toBeInstanceOf(AccessDenied);
    expect(store.customers).toEqual([]);
  });
});

describe("the Marketing level's unsubscribe", () => {
  it("records the unsubscribe as theirs", async () => {
    const c = seed({
      id: "c1",
      email: "robin@example.com",
      marketingConsentAt: new Date("2026-01-01"),
      marketingConsentSource: "booking_form",
    });
    await recordConsent(ctx(marketing), {
      customerId: "c1",
      kind: "MARKETING_EMAIL",
      given: false,
      source: "staff:marketing-1",
    });
    expect(c.marketingUnsubscribedAt).toEqual(now);
    expect(store.events).toEqual([
      expect.objectContaining({
        summary: "Marketing email: unsubscribed",
        data: { kind: "MARKETING_EMAIL", given: false, source: "staff:marketing-1" },
      }),
    ]);
  });

  it("holds for someone with no yes on record, and an import never undoes it", async () => {
    const c = seed({ id: "c1", email: "robin@example.com" });
    await recordConsent(ctx(marketing), {
      customerId: "c1",
      kind: "MARKETING_EMAIL",
      given: false,
      source: "staff:marketing-1",
    });
    const out = await importContacts(ctx(marketing), boatShow({ email: "robin@example.com" }));
    expect(out).toEqual({ changed: 0, unchanged: 1, leftOut: 0 });
    expect(c).toMatchObject({ marketingUnsubscribedAt: now, marketingConsentAt: null });
  });

  it("can't change someone's text agreement", async () => {
    seed({ id: "c1", email: "robin@example.com" });
    await expect(
      recordConsent(ctx(marketing), {
        customerId: "c1",
        kind: "SMS",
        given: true,
        source: "staff:marketing-1",
      })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(store.customers[0].smsConsentAt).toBeNull();
  });
});

describe("the re-consent sign the Resend sync reads", () => {
  // contacts.reads RECONSENTED relies on this: the person's own yes over an
  // unsubscribe clears marketing_unsubscribed_at, and the event keeps it.
  it("keeps the old unsubscribe in the consent event's before", async () => {
    const ana = seed({
      id: "c-ana",
      email: "ana@x.com",
      userId: "u-ana",
      marketingConsentAt: new Date("2026-09-01"),
      marketingConsentSource: "booking_form",
      resendContactId: "rc_ana",
    });
    await recordConsent(ctx(), {
      customerId: "c-ana",
      kind: "MARKETING_EMAIL",
      given: false,
      source: "staff:admin-1",
    });
    expect(ana.marketingUnsubscribedAt).toEqual(now);
    const later = new Date("2026-10-23T09:00:00.000Z");
    await recordConsent(
      { ...ctx({ kind: "GUEST", userId: "u-ana" }), now: later },
      { customerId: "c-ana", kind: "MARKETING_EMAIL", given: true, source: "profile settings" }
    );
    expect(ana.marketingConsentAt).toEqual(later);
    expect(store.events.at(-1)).toMatchObject({
      type: "customer.consent_changed",
      data: { kind: "MARKETING_EMAIL", given: true },
      before: { marketingUnsubscribedAt: now },
    });
  });
});

describe("recordResendSync", () => {
  const read = new Date("2026-10-01T00:00:00.000Z");

  it("marks the push done without counting it as a change", async () => {
    const c = seed({
      id: "c1",
      email: "a@x.com",
      marketingConsentAt: read,
      marketingConsentSource: "x",
      updatedAt: read,
    });
    const out = await recordResendSync(ctx(systemActor("resend-sync")), {
      customerId: "c1",
      readUpdatedAt: new Date(read),
      resendContactId: "rc_1",
      unsubscribedInResend: false,
    });
    expect(out).toEqual({ synced: true });
    expect(c).toMatchObject({ resendContactId: "rc_1", resendSyncedAt: now, updatedAt: read });
  });

  it("leaves a customer who changed meanwhile waiting, keeping Resend's id", async () => {
    const c = seed({ id: "c1", email: "a@x.com", updatedAt: new Date("2026-10-02T00:00:00Z") });
    const out = await recordResendSync(ctx(systemActor("resend-sync")), {
      customerId: "c1",
      readUpdatedAt: read,
      resendContactId: "rc_1",
      unsubscribedInResend: true,
    });
    expect(out).toEqual({ synced: false });
    expect(c).toMatchObject({
      resendContactId: "rc_1",
      resendSyncedAt: null,
      marketingUnsubscribedAt: null,
    });
  });

  it("leaves it waiting even when something marked it synced meanwhile", async () => {
    // A webhook's unsubscribe Resend held, recorded while this push was on its way: the push
    // may have landed after it, so the next sync tells Resend again.
    const changed = new Date("2026-10-02T00:00:00Z");
    const c = seed({
      id: "c1",
      email: "a@x.com",
      resendContactId: "rc_1",
      resendSyncedAt: changed,
      marketingUnsubscribedAt: changed,
      updatedAt: changed,
    });
    const out = await recordResendSync(ctx(systemActor("resend-sync")), {
      customerId: "c1",
      readUpdatedAt: read,
      resendContactId: "rc_1",
      unsubscribedInResend: false,
    });
    expect(out).toEqual({ synced: false });
    expect(c).toMatchObject({ resendContactId: "rc_1", resendSyncedAt: null, updatedAt: changed });
  });

  it("takes Resend's unsubscribe as the customer's", async () => {
    const c = seed({
      id: "c1",
      email: "a@x.com",
      marketingConsentAt: read,
      marketingConsentSource: "x",
      updatedAt: read,
    });
    await recordResendSync(ctx(systemActor("resend-sync")), {
      customerId: "c1",
      readUpdatedAt: read,
      resendContactId: "rc_1",
      unsubscribedInResend: true,
    });
    expect(c).toMatchObject({
      marketingUnsubscribedAt: now,
      resendSyncedAt: now,
      resendContactId: "rc_1",
    });
    expect(store.events).toEqual([
      expect.objectContaining({ summary: "Marketing email: unsubscribed", channel: "resend" }),
    ]);
  });
});

describe("recordResendSync, after a yes over an old unsubscribe", () => {
  const read = new Date("2026-10-01T00:00:00.000Z");
  const push = (over: Partial<Parameters<typeof recordResendSync>[1]> = {}) =>
    recordResendSync(ctx(systemActor("resend-sync")), {
      customerId: "c1",
      readUpdatedAt: read,
      resendContactId: "rc_1",
      unsubscribedInResend: false,
      reconsented: true,
      ...over,
    });

  it("keeps in the history that the push used that yes up", async () => {
    seed({ id: "c1", email: "a@x.com", updatedAt: read });
    await push();
    expect(store.events).toEqual([
      expect.objectContaining({ customerId: "c1", type: EVENT_TYPES.MARKETING_RESUBSCRIBED }),
    ]);
  });

  it("doesn't when the push didn't count, or had no old unsubscribe to lift", async () => {
    seed({ id: "c1", email: "a@x.com", updatedAt: read });
    await push({ readUpdatedAt: new Date("2026-09-01") });
    await push({ reconsented: false });
    expect(store.events).toEqual([]);
  });

  it("says when the customer was deleted meanwhile", async () => {
    expect(await push()).toEqual({ synced: false, gone: true });
    expect(store.events).toEqual([]);
  });
});

describe("recordOffLists", () => {
  const off = (resendContactId: string) =>
    recordOffLists(ctx(systemActor("resend-sync")), { customerId: "c1", resendContactId });
  const synced = new Date("2026-10-10T00:00:00Z");

  it("forgets the contact and waits, so they go back on if the rule lets them", async () => {
    const c = seed({ id: "c1", email: "a@x.com", resendContactId: "rc_1", resendSyncedAt: synced });
    const changed = c.updatedAt;
    await off("rc_1");
    expect(c).toMatchObject({
      resendContactId: null,
      resendSyncedAt: null,
      marketingUnsubscribedAt: null,
      updatedAt: changed,
    });
    expect(store.events).toEqual([]);
  });

  it("leaves a contact found meanwhile for the next sync, and a deleted customer alone", async () => {
    const c = seed({ id: "c1", email: "a@x.com", resendContactId: "rc_2", resendSyncedAt: synced });
    await off("rc_1");
    expect(c).toMatchObject({ resendContactId: "rc_2", resendSyncedAt: synced });
    store.customers = [];
    await expect(off("rc_1")).resolves.toBeUndefined();
  });
});

describe("recordResendUnsubscribes", () => {
  it("unsubscribes each known address once, and ignores the rest", async () => {
    const c = seed({
      id: "c1",
      email: "a@x.com",
      marketingConsentAt: new Date("2026-01-01"),
      marketingConsentSource: "x",
    });
    const at = new Date("2026-10-20T00:00:00Z");
    const out = await recordResendUnsubscribes(ctx(systemActor("resend-webhook")), {
      emails: ["A@x.com", "a@x.com", "nobody@x.com", " "],
      at,
    });
    expect(out).toEqual({ emails: 2 });
    expect(c.marketingUnsubscribedAt).toEqual(at);
    expect(store.events).toHaveLength(1);
  });

  it("changes nothing when the person's own yes came after the unsubscribe", async () => {
    const c = seed({
      id: "c1",
      email: "a@x.com",
      marketingConsentAt: new Date("2026-10-21"),
      marketingConsentSource: "profile settings",
    });
    const late = { emails: ["a@x.com"], at: new Date("2026-10-20T00:00:00Z") };
    await recordResendUnsubscribes(ctx(systemActor("resend-webhook")), late);
    expect(c.marketingUnsubscribedAt).toBeNull();

    // Anyone could have typed their address into the news form: it counts from now, the newer of the two.
    c.marketingConsentSource = "news form";
    await recordResendUnsubscribes(ctx(systemActor("resend-webhook")), late);
    expect(c.marketingUnsubscribedAt).toEqual(now);
  });

  it("unsubscribes someone with no yes on record", async () => {
    const c = seed({ id: "c1", email: "a@x.com" });
    const at = new Date("2026-10-20T00:00:00Z");
    await recordResendUnsubscribes(ctx(systemActor("resend-webhook")), { emails: ["a@x.com"], at });
    expect(c.marketingUnsubscribedAt).toEqual(at);
  });

  const synced = new Date("2026-10-10T00:00:00Z");
  const at = new Date("2026-10-20T00:00:00Z");
  const webhook = () => ctx(systemActor("resend-webhook"));
  const subscriber = (over: Partial<CustomerRow> = {}) =>
    seed({
      id: "c1",
      email: "a@x.com",
      marketingConsentAt: new Date("2026-01-01"),
      marketingConsentSource: "x",
      resendContactId: "rc_1",
      resendSyncedAt: synced,
      ...over,
    });

  it("doesn't hold up a campaign for an unsubscribe Resend reported itself", async () => {
    const c = subscriber();
    await recordResendUnsubscribes(webhook(), {
      emails: ["a@x.com"],
      at,
      inResend: { contactId: "rc_1", deleted: false },
    });
    expect(c).toMatchObject({ marketingUnsubscribedAt: at, resendSyncedAt: now });
  });

  it("doesn't mark a spam complaint or a bounce synced", async () => {
    // Neither is in Resend's contact yet. updateCustomer's consent change puts the row back in
    // the sync's queue (test/db/marketing-consent.test.ts); the fake leaves the old time.
    for (const event of [
      { emails: ["a@x.com"], at, inResend: null },
      { emails: ["a@x.com"], at, bounced: true, inResend: null },
    ]) {
      store.customers = [];
      const c = subscriber();
      await recordResendUnsubscribes(webhook(), event);
      expect(c.marketingUnsubscribedAt).toEqual(at);
      expect(c.resendSyncedAt).toEqual(synced);
    }
  });

  it("leaves an unsubscribe from before KOS's last push for the sync", async () => {
    const c = subscriber();
    const before = new Date("2026-10-09T00:00:00Z");
    await recordResendUnsubscribes(webhook(), {
      emails: ["a@x.com"],
      at: before,
      inResend: { contactId: "rc_1", deleted: false },
    });
    expect(c).toMatchObject({ marketingUnsubscribedAt: before, resendSyncedAt: synced });
  });

  it("records a campaign's hard bounce as an unsubscribe, once", async () => {
    const c = subscriber();
    const bounce = { emails: ["a@x.com"], at, bounced: true, inResend: null };
    await recordResendUnsubscribes(webhook(), bounce);
    expect(c.marketingUnsubscribedAt).toEqual(at);
    expect(store.events).toEqual([
      expect.objectContaining({
        data: { kind: "MARKETING_EMAIL", given: false, source: "resend:bounced" },
      }),
    ]);
    // Resend delivers it again: nothing changes.
    await recordResendUnsubscribes(webhook(), { ...bounce, at: new Date("2026-10-21") });
    expect(c.marketingUnsubscribedAt).toEqual(at);
    expect(store.events).toHaveLength(1);
  });
});

describe("campaign sending", () => {
  // The rows here hold only what the send reads: no words, no list, no offer.
  const reviewed = { fields: { offerId: null }, offer: null } as unknown as ReviewedCampaign;
  const claim = {
    campaignId: "camp-1",
    reviewed,
    recipientCount: 10,
    textRecipientCount: null,
    scheduledAt: null,
  };

  it("claims a draft once: a second click is refused", async () => {
    store.campaigns.push({
      id: "camp-1",
      status: "DRAFT",
      resendBroadcastId: null,
      offerId: null,
    });
    await claimCampaignSend(ctx(), claim);
    await expect(claimCampaignSend(ctx(), claim)).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses a campaign that doesn't exist, and a broker", async () => {
    await expect(claimCampaignSend(ctx(), { ...claim, campaignId: "nope" })).rejects.toMatchObject({
      status: 404,
    });
    store.campaigns.push({ id: "camp-1", status: "DRAFT", resendBroadcastId: null });
    await expect(claimCampaignSend(ctx(broker), claim)).rejects.toMatchObject({ status: 403 });
  });

  it("unschedules only the schedule it was given", async () => {
    store.campaigns.push({
      id: "camp-1",
      status: "SCHEDULED",
      resendBroadcastId: "b_1",
      name: "Fall",
      subject: "Fall on the water",
    });
    await expect(
      unscheduleCampaign(ctx(), { campaignId: "camp-1", resendBroadcastId: "b_2" })
    ).rejects.toBeInstanceOf(ConflictError);
    await unscheduleCampaign(ctx(), { campaignId: "camp-1", resendBroadcastId: "b_1" });
    expect(store.campaigns[0].status).toBe("DRAFT");
  });
});
