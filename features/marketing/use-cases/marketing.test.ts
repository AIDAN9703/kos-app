import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { CustomerRow, NewCustomer } from "@/features/customers/customer.types";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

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
    name?: string;
    subject?: string;
  }[],
  events: [] as Record<string, unknown>[],
  locks: [] as string[],
  nextId: 1,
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
  importContacts,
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
});

describe("importContacts", () => {
  const input = (
    contacts: { email: string; firstName?: string | null; lastName?: string | null }[]
  ) => ({
    list: "Boat show",
    how: "Signed up at our booth",
    when: "Mar 2026",
    contacts: contacts.map((c) => ({ firstName: null, lastName: null, ...c })),
  });

  it("adds new people to the list, subscribed, with when and how (rule 14.2)", async () => {
    const out = await importContacts(
      ctx(),
      input([{ email: " Ana@X.com ", firstName: "Ana", lastName: "Ruiz" }])
    );
    expect(out).toEqual({
      added: 1,
      subscribed: 0,
      alreadySubscribed: 0,
      keptUnsubscribed: 0,
      skipped: 0,
    });
    const [ana] = store.customers;
    expect(ana).toMatchObject({
      name: "Ana Ruiz",
      email: "ana@x.com",
      source: "import:Boat show",
      marketingConsentAt: now,
      marketingConsentSource: "import:Boat show: Signed up at our booth (agreed Mar 2026)",
      resendSyncedAt: null,
    });
    expect(store.locks).toEqual(["email:ana@x.com"]);
    expect(store.events).toEqual([
      expect.objectContaining({
        customerId: ana.id,
        type: "customer.consent_changed",
        summary: "Marketing email: consent given",
      }),
    ]);
  });

  it("records consent for a customer without a record, and keeps their list", async () => {
    const guest = seed({ id: "c-guest", email: "guest@x.com", source: "booking" });
    const out = await importContacts(ctx(), input([{ email: "guest@x.com" }]));
    expect(out.subscribed).toBe(1);
    expect(guest.source).toBe("booking");
    expect(guest.marketingConsentAt).toEqual(now);
    expect(guest.marketingConsentSource).toBe(
      "import:Boat show: Signed up at our booth (agreed Mar 2026)"
    );
  });

  it("never signs up again someone who unsubscribed, and leaves subscribers be", async () => {
    const out1 = seed({
      id: "c-out",
      email: "out@x.com",
      marketingConsentAt: new Date("2026-01-01"),
      marketingConsentSource: "legacy:QuickBooks",
      marketingUnsubscribedAt: new Date("2026-02-01"),
    });
    const inList = seed({
      id: "c-in",
      email: "in@x.com",
      marketingConsentAt: new Date("2026-01-01"),
      marketingConsentSource: "booking_form",
    });
    const out = await importContacts(ctx(), input([{ email: "out@x.com" }, { email: "in@x.com" }]));
    expect(out).toMatchObject({
      added: 0,
      subscribed: 0,
      alreadySubscribed: 1,
      keptUnsubscribed: 1,
    });
    expect(out1.marketingUnsubscribedAt).toEqual(new Date("2026-02-01"));
    expect(inList.marketingConsentSource).toBe("booking_form");
    expect(store.events).toEqual([]);
  });

  it("skips relay addresses and repeats, and is safe to run twice", async () => {
    const batch = input([
      { email: "abc@reply.boatsetter.com" },
      { email: "a@x.com" },
      { email: "A@x.com" },
    ]);
    expect(await importContacts(ctx(), batch)).toMatchObject({ added: 1, skipped: 1 });
    expect(await importContacts(ctx(), batch)).toMatchObject({
      added: 0,
      alreadySubscribed: 1,
      skipped: 1,
    });
    expect(store.customers).toHaveLength(1);
  });

  it("needs marketing:send", async () => {
    await expect(importContacts(ctx(broker), input([{ email: "a@x.com" }]))).rejects.toBeInstanceOf(
      AccessDenied
    );
  });

  it("lets the Marketing level import a batch that meets past guests and leads", async () => {
    const guest = seed({
      id: "c-guest",
      name: "Robin Guest",
      email: "robin@example.com",
      phone: "+15555550123",
      source: "booking",
      smsConsentAt: new Date("2026-05-01"),
      smsConsentSource: "booking_form",
    });
    const lead = seed({ id: "c-lead", email: "dana@example.com", source: "inquiry" });
    const out = await importContacts(
      ctx(marketing),
      input([
        { email: "robin@example.com", firstName: "Someone", lastName: "Else" },
        { email: "dana@example.com" },
        { email: "sam@example.com", firstName: "Sam" },
      ])
    );
    expect(out).toMatchObject({ added: 1, subscribed: 2, skipped: 0 });
    const consent = "import:Boat show: Signed up at our booth (agreed Mar 2026)";
    // Only their marketing-email consent is recorded: name, list and texts stay as they were.
    expect(guest).toMatchObject({
      name: "Robin Guest",
      source: "booking",
      marketingConsentAt: now,
      marketingConsentSource: consent,
      smsConsentAt: new Date("2026-05-01"),
      smsConsentSource: "booking_form",
    });
    expect(lead).toMatchObject({ source: "inquiry", marketingConsentSource: consent });
    expect(store.events.map((e) => (e.data as { kind: string }).kind)).toEqual([
      "MARKETING_EMAIL",
      "MARKETING_EMAIL",
      "MARKETING_EMAIL",
    ]);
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
        summary: "Marketing email: consent withdrawn",
        data: { kind: "MARKETING_EMAIL", given: false, source: "staff:marketing-1" },
      }),
    ]);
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
  // contacts.reads RECONSENTED relies on this: consent given again over an
  // unsubscribe clears marketing_unsubscribed_at, and the event keeps it.
  it("keeps the old unsubscribe in the consent event's before", async () => {
    const ana = seed({
      id: "c-ana",
      email: "ana@x.com",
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
      { ...ctx(), now: later },
      { customerId: "c-ana", kind: "MARKETING_EMAIL", given: true, source: "profile" }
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

  it("changes nothing when consent came after the unsubscribe", async () => {
    const c = seed({
      id: "c1",
      email: "a@x.com",
      marketingConsentAt: new Date("2026-10-21"),
      marketingConsentSource: "x",
    });
    await recordResendUnsubscribes(ctx(systemActor("resend-webhook")), {
      emails: ["a@x.com"],
      at: new Date("2026-10-20T00:00:00Z"),
    });
    expect(c.marketingUnsubscribedAt).toBeNull();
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
  it("claims a draft once: a second click is refused", async () => {
    store.campaigns.push({ id: "camp-1", status: "DRAFT", resendBroadcastId: null });
    const claim = { campaignId: "camp-1", recipientCount: 10, scheduledAt: null };
    await claimCampaignSend(ctx(), claim);
    await expect(claimCampaignSend(ctx(), claim)).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses a campaign that doesn't exist, and a broker", async () => {
    await expect(
      claimCampaignSend(ctx(), { campaignId: "nope", recipientCount: 1, scheduledAt: null })
    ).rejects.toMatchObject({
      status: 404,
    });
    store.campaigns.push({ id: "camp-1", status: "DRAFT", resendBroadcastId: null });
    await expect(
      claimCampaignSend(ctx(broker), { campaignId: "camp-1", recipientCount: 1, scheduledAt: null })
    ).rejects.toMatchObject({ status: 403 });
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
