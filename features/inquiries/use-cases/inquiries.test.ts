import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { replyDueAt } from "@/features/inquiries/domain/inquiry-status";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields, StageError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import type { InquiryRow } from "../inquiry.types";

/** The inquiry use cases against an in-memory inquiry table, with the customer and trip modules stubbed. */
const store = vi.hoisted(() => ({
  inquiries: [] as InquiryRow[],
  events: [] as Record<string, unknown>[],
  sent: [] as Record<string, unknown>[],
  alerts: [] as Record<string, unknown>[],
  links: [] as [string, string][],
  outcomes: [] as [string, string][],
  inbound: new Map<string, { id: string; subject: string | null; inquiryId: string | null }>(),
  stored: [] as { id: string; messageId: string; inquiryId: string | null; parseStatus: string }[],
  staff: new Map<string, string>([
    ["admin-1", "Ada Admin"],
    ["broker-1", "Bo Broker"],
    ["broker-2", "Cy Broker"],
  ]),
  customer: {
    customerId: "cust-1",
    name: "Maria Lopez",
    email: "maria@example.com" as string | null,
  },
  nextId: 1,
}));

vi.mock("@/features/inquiries/queries/inquiries.reads", () => ({
  getInquiry: async (_q: unknown, id: string) => {
    const row = store.inquiries.find((i) => i.id === id);
    return row
      ? { ...row, staffName: row.staffUserId ? (store.staff.get(row.staffUserId) ?? null) : null }
      : null;
  },
  findStaffMember: async (_q: unknown, userId: string) => {
    const name = store.staff.get(userId);
    return name ? { userId, name, email: `${userId}@kos.test` } : null;
  },
}));

vi.mock("@/features/inquiries/queries/inquiries.writes", () => ({
  insertInquiry: async (_tx: unknown, row: Record<string, unknown>) => {
    const id = `inq-${store.nextId++}`;
    const createdAt = row.createdAt as Date;
    store.inquiries.push({
      id,
      status: row.status as InquiryRow["status"],
      channel: row.channel as InquiryRow["channel"],
      websiteForm: (row.websiteForm ?? null) as InquiryRow["websiteForm"],
      customerId: row.customerId as string,
      customerName: store.customer.name,
      customerEmail: store.customer.email,
      customerPhone: null,
      message: (row.message ?? null) as string | null,
      boatId: null,
      boatName: null,
      regionId: null,
      preferredDate: (row.preferredDate ?? null) as string | null,
      guestCount: (row.guestCount ?? null) as number | null,
      occasion: (row.occasion ?? null) as string | null,
      budgetCents: (row.budgetCents ?? null) as number | null,
      staffUserId: (row.staffUserId ?? null) as string | null,
      staffName: null,
      firstRepliedAt: (row.firstRepliedAt ?? null) as Date | null,
      replyDueAt: replyDueAt(createdAt),
      overdue: false,
      convertedTripId: null,
      closeReason: null,
      createdAt,
    });
    return { id };
  },
  lockInquiry: async (_tx: unknown, id: string) => {
    const row = store.inquiries.find((i) => i.id === id);
    if (!row) throw new AccessDenied("That inquiry doesn't exist.", 404);
    return {
      ...row,
      staffName: row.staffUserId ? (store.staff.get(row.staffUserId) ?? null) : null,
    };
  },
  updateInquiry: async (_tx: unknown, id: string, patch: Partial<InquiryRow>) => {
    Object.assign(store.inquiries.find((i) => i.id === id)!, patch);
  },
  claimInquiryRow: async (_tx: unknown, id: string, userId: string) => {
    const row = store.inquiries.find((i) => i.id === id)!;
    if (row.staffUserId !== null) return false;
    row.staffUserId = userId;
    return true;
  },
  linkInboundEmail: async (_tx: unknown, inboundEmailId: string, inquiryId: string) => {
    store.links.push([inboundEmailId, inquiryId]);
    const email = store.inbound.get(inboundEmailId);
    if (email) email.inquiryId = inquiryId;
  },
}));

vi.mock("@/features/inquiries/queries/inbound-emails.reads", () => ({
  getInboundEmailByMessageId: async (_q: unknown, messageId: string) =>
    store.stored.find((e) => e.messageId === messageId) ?? null,
}));

vi.mock("@/features/inquiries/queries/inbound-emails.writes", () => ({
  insertInboundEmail: async (_tx: unknown, row: { messageId: string }) => {
    if (store.stored.some((e) => e.messageId === row.messageId)) return null;
    const id = `email-${store.stored.length + 1}`;
    store.stored.push({ id, messageId: row.messageId, inquiryId: null, parseStatus: "PENDING" });
    return { id };
  },
  lockInboundEmail: async (_tx: unknown, id: string) => {
    const row = store.inbound.get(id);
    if (!row) throw new AccessDenied("That email isn't stored.", 404);
    return { ...row };
  },
  setInboundEmailOutcome: async (_tx: unknown, id: string, o: { parseStatus: string }) =>
    void store.outcomes.push([id, o.parseStatus]),
}));

vi.mock("@/features/customers/use-cases/find-or-create-customer", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/customers/use-cases/find-or-create-customer")
  >()),
  findOrCreateCustomer: vi.fn(async () => ({
    customerId: store.customer.customerId,
    created: false,
  })),
}));
vi.mock("@/features/history/log", () => ({
  logEvent: async (_ctx: unknown, e: Record<string, unknown>) => {
    store.events.push(e);
    return `event-${store.events.length}`;
  },
}));
vi.mock("@/features/messaging/send", () => ({
  sendMessage: async (m: Record<string, unknown>) => {
    store.sent.push(m);
    return "sent";
  },
}));
vi.mock("@/features/messaging/alerts", () => ({
  alertTeam: async (a: Record<string, unknown>) => void store.alerts.push(a),
}));
// The flows in the barrel import the database client: never reached here.
vi.mock("@/database/client", () => ({ db: {} }));
const createTrip = vi.hoisted(() => vi.fn());
vi.mock("@/features/trips/use-cases/create-trip", () => ({ createTrip }));

const { findOrCreateCustomer } = await import(
  "@/features/customers/use-cases/find-or-create-customer"
);
const {
  addInquiryNote,
  assignInquiry,
  claimInquiry,
  closeInquiry,
  convertInquiry,
  recordInquiryReply,
  reopenInquiry,
  storeInboundEmail,
  submitInquiry,
} = await import("./index");
const { recordMarketplaceLead } = await import("./record-marketplace-lead");

const now = new Date("2026-10-22T15:00:00.000Z");
const tx = { name: "tx" } as unknown as Tx;
let effects: (() => Promise<unknown>)[] = [];
const ctx = (actor: Actor): Ctx => ({ tx, actor, now, after: (e) => void effects.push(e) });
const runEffects = async () => {
  for (const e of effects) await e();
  effects = [];
};
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };
const site = systemActor("public-form");
const contact = { name: "Maria Lopez", email: "maria@example.com", source: "inquiry" };

beforeEach(() => {
  store.inquiries = [];
  store.events = [];
  store.sent = [];
  store.alerts = [];
  store.links = [];
  store.outcomes = [];
  store.inbound = new Map();
  store.stored = [];
  store.customer = { customerId: "cust-1", name: "Maria Lopez", email: "maria@example.com" };
  store.nextId = 1;
  effects = [];
  createTrip.mockReset();
});

async function newInquiry(
  actor: Actor = site,
  extra: Partial<Parameters<typeof submitInquiry>[1]> = {}
) {
  const out = await submitInquiry(ctx(actor), {
    contact,
    channel: "WEBSITE",
    websiteForm: "CONTACT",
    ...extra,
  });
  await runEffects();
  return store.inquiries.find((i) => i.id === out.inquiryId)!;
}

describe("submitInquiry", () => {
  it("files a public form as NEW and unassigned, then acknowledges and alerts once committed", async () => {
    const out = await submitInquiry(ctx(site), {
      contact,
      channel: "WEBSITE",
      websiteForm: "HOME",
      message: "  A sunset cruise?  ",
      preferredDate: "2026-11-02",
      guestCount: 8,
    });
    expect(store.sent).toHaveLength(0);
    expect(effects).toHaveLength(2);
    await runEffects();

    const inquiry = store.inquiries[0];
    expect(out).toEqual({ inquiryId: inquiry.id, customerId: "cust-1" });
    expect(inquiry).toMatchObject({
      status: "NEW",
      staffUserId: null,
      message: "A sunset cruise?",
      guestCount: 8,
    });
    expect(store.events[0]).toMatchObject({
      type: "inquiry.received",
      inquiryId: inquiry.id,
      customerId: "cust-1",
      // What the sender typed, which a form never writes onto an existing customer.
      data: { contact: { name: "Maria Lopez", email: "maria@example.com", phone: null } },
    });
    expect(store.sent[0]).toMatchObject({
      dedupeKey: `inquiry_received:${inquiry.id}`,
      template: "guest.inquiry_received",
      to: { address: "maria@example.com" },
      data: { name: "Maria Lopez", preferredDate: "2026-11-02", replyWithinHours: 24 },
    });
    expect(store.alerts[0]).toMatchObject({
      kind: "new_inquiry",
      inquiryId: inquiry.id,
      dedupeKey: `team:new_inquiry:${inquiry.id}`,
    });
    expect(vi.mocked(findOrCreateCustomer)).toHaveBeenCalledWith(expect.anything(), contact);
  });

  it("gives a staff-logged inquiry to its logger, and to someone else only with inquiry:assign", async () => {
    expect((await newInquiry(broker, { channel: "PHONE", websiteForm: null })).staffUserId).toBe(
      "broker-1"
    );
    await expect(
      submitInquiry(ctx(broker), { contact, channel: "PHONE", staffUserId: "broker-2" })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect((await newInquiry(admin, { staffUserId: "broker-2" })).staffUserId).toBe("broker-2");
  });

  it("gives an inquiry only to an admin or a broker, and lets no form choose", async () => {
    await expect(
      submitInquiry(ctx(admin), { contact, channel: "PHONE", staffUserId: "guest-9" })
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      submitInquiry(ctx(site), { contact, channel: "WEBSITE", staffUserId: "broker-2" })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(store.inquiries).toHaveLength(0);
  });

  it("logs one staff already answered as REPLIED, with no acknowledgement", async () => {
    const inquiry = await newInquiry(broker, {
      channel: "INSTAGRAM",
      websiteForm: null,
      alreadyReplied: true,
    });
    expect(inquiry).toMatchObject({ status: "REPLIED", firstRepliedAt: now });
    expect(store.sent).toHaveLength(0);
    expect(store.alerts).toHaveLength(1);
  });

  it("doesn't email a marketplace lead directly, nor a customer with no email", async () => {
    await newInquiry(site, { channel: "BOATSETTER", websiteForm: null });
    store.customer.email = null;
    await newInquiry(site);
    expect(store.sent).toHaveLength(0);
    expect(store.alerts).toHaveLength(2);
  });

  it("refuses bad numbers and dates per field", async () => {
    await expect(
      submitInquiry(ctx(site), { contact, channel: "WEBSITE", guestCount: 0 })
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      submitInquiry(ctx(site), { contact, channel: "WEBSITE", preferredDate: "next week" })
    ).rejects.toBeInstanceOf(InvalidFields);
  });

  it("links the stored email it came from", async () => {
    const inquiry = await newInquiry(site, {
      channel: "GETMYBOAT",
      websiteForm: null,
      inboundEmailId: "email-1",
    });
    expect(store.links).toEqual([["email-1", inquiry.id]]);
  });
});

describe("claim and assign", () => {
  it("claims an unassigned inquiry; a second claimer gets a conflict", async () => {
    const inquiry = await newInquiry();
    await claimInquiry(ctx(broker), { inquiryId: inquiry.id });
    await claimInquiry(ctx(broker), { inquiryId: inquiry.id });
    expect(inquiry.staffUserId).toBe("broker-1");
    expect(store.events.filter((e) => e.type === "inquiry.claimed")).toHaveLength(1);
    const second: Actor = { kind: "STAFF", userId: "broker-2", roles: ["broker"] };
    await expect(claimInquiry(ctx(second), { inquiryId: inquiry.id })).rejects.toBeInstanceOf(
      ConflictError
    );
  });

  it("assigns only to staff, needs inquiry:assign, and unassigns with null", async () => {
    const inquiry = await newInquiry();
    await expect(
      assignInquiry(ctx(broker), { inquiryId: inquiry.id, staffUserId: "broker-1" })
    ).rejects.toBeInstanceOf(AccessDenied);
    await expect(
      assignInquiry(ctx(admin), { inquiryId: inquiry.id, staffUserId: "guest-9" })
    ).rejects.toBeInstanceOf(InvalidFields);
    await assignInquiry(ctx(admin), { inquiryId: inquiry.id, staffUserId: "broker-2" });
    expect(inquiry.staffUserId).toBe("broker-2");
    await assignInquiry(ctx(admin), { inquiryId: inquiry.id, staffUserId: null });
    expect(inquiry.staffUserId).toBeNull();
    expect(store.events.filter((e) => e.type === "inquiry.assigned").map((e) => e.summary)).toEqual(
      ["Inquiry assigned to Cy Broker", "Inquiry unassigned"]
    );
  });
});

describe("reply, note, close, reopen", () => {
  it("the first reply stamps first_replied_at and makes it REPLIED; later replies only log", async () => {
    const inquiry = await newInquiry();
    await recordInquiryReply(ctx(broker), {
      inquiryId: inquiry.id,
      method: "PHONE",
      summary: "Called, sent options",
    });
    expect(inquiry).toMatchObject({ status: "REPLIED", firstRepliedAt: now });
    const later = new Date(now.getTime() + 3_600_000);
    await recordInquiryReply(
      { ...ctx(broker), now: later },
      { inquiryId: inquiry.id, method: "EMAIL", summary: "Follow-up" }
    );
    expect(inquiry.firstRepliedAt).toEqual(now);
    expect(store.events.filter((e) => e.type === "inquiry.replied")).toHaveLength(2);
    await expect(
      recordInquiryReply(ctx(broker), { inquiryId: inquiry.id, method: "EMAIL", summary: " " })
    ).rejects.toBeInstanceOf(InvalidFields);
  });

  it("closes with a reason, refuses a second close, and reopens to NEW", async () => {
    const inquiry = await newInquiry();
    await addInquiryNote(ctx(broker), { inquiryId: inquiry.id, content: "Wants a catamaran" });
    await closeInquiry(ctx(broker), {
      inquiryId: inquiry.id,
      reason: "NO_ANSWER",
      note: "3 calls",
    });
    expect(inquiry).toMatchObject({ status: "CLOSED", closeReason: "NO_ANSWER" });
    await expect(
      closeInquiry(ctx(broker), { inquiryId: inquiry.id, reason: "SPAM" })
    ).rejects.toBeInstanceOf(StageError);
    await reopenInquiry(ctx(broker), { inquiryId: inquiry.id });
    expect(inquiry).toMatchObject({ status: "NEW", closeReason: null });
    expect(store.events.map((e) => e.type)).toEqual([
      "inquiry.received",
      "note.added",
      "inquiry.closed",
      "inquiry.reopened",
    ]);
  });

  it("needs inquiry:edit", async () => {
    const inquiry = await newInquiry();
    const captain: Actor = { kind: "STAFF", userId: "cap-1", roles: ["captain"] };
    await expect(
      addInquiryNote(ctx(captain), { inquiryId: inquiry.id, content: "x" })
    ).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("convertInquiry", () => {
  it("creates the trip for the inquiry's customer, keeps its owner, and marks it CONVERTED", async () => {
    const inquiry = await newInquiry(broker, {
      channel: "PHONE",
      websiteForm: null,
      occasion: "Birthday",
    });
    createTrip.mockResolvedValue({ tripId: "trip-1", number: 1042, warnings: [] });
    const trip = { boats: [], channel: "PHONE" as const };
    expect(await convertInquiry(ctx(broker), { inquiryId: inquiry.id, trip })).toEqual({
      tripId: "trip-1",
      number: 1042,
    });
    expect(createTrip).toHaveBeenCalledWith(expect.anything(), {
      boats: [],
      channel: "PHONE",
      customer: { customerId: "cust-1" },
      inquiryId: inquiry.id,
      staffUserId: "broker-1",
      occasion: "Birthday",
    });
    expect(inquiry.status).toBe("CONVERTED");
    expect(store.events.at(-1)).toMatchObject({
      type: "inquiry.converted",
      tripId: "trip-1",
      summary: "Inquiry became KOS-1042",
    });
    await expect(
      convertInquiry(ctx(broker), { inquiryId: inquiry.id, trip })
    ).rejects.toBeInstanceOf(StageError);
  });
});

describe("recordMarketplaceLead", () => {
  const lead = {
    channel: "BOATSETTER" as const,
    name: "Jane Doe",
    email: null,
    phone: null,
    relayEmail: "jane@reply.boatsetter.com",
    preferredDate: "2026-11-15",
    guestCount: 6,
    boatName: "Azimut 55",
    message: "Is it free that day?",
    threadUrl: "https://www.boatsetter.com/inbox/123",
  };

  it("makes one inquiry per stored email, with the parse status", async () => {
    store.inbound.set("email-1", { id: "email-1", subject: "New inquiry", inquiryId: null });
    const first = await recordMarketplaceLead(ctx(systemActor("inbound-email")), {
      inboundEmailId: "email-1",
      lead,
      method: "PARSED",
      bodyText: "…",
    });
    expect(first.created).toBe(true);
    expect(store.outcomes).toEqual([["email-1", "PARSED"]]);
    const inquiry = store.inquiries[0];
    expect(inquiry).toMatchObject({
      channel: "BOATSETTER",
      guestCount: 6,
      preferredDate: "2026-11-15",
    });
    expect(inquiry.message).toBe(
      "Boat: Azimut 55\n\nIs it free that day?\n\nMarketplace thread: https://www.boatsetter.com/inbox/123"
    );
    expect(vi.mocked(findOrCreateCustomer)).toHaveBeenLastCalledWith(expect.anything(), {
      name: "Jane Doe",
      email: null,
      relayEmail: "jane@reply.boatsetter.com",
      phone: null,
      source: "inquiry",
    });

    const again = await recordMarketplaceLead(ctx(systemActor("inbound-email")), {
      inboundEmailId: "email-1",
      lead,
      method: "PARSED",
      bodyText: "…",
    });
    expect(again).toEqual({ inquiryId: inquiry.id, created: false });
    expect(store.inquiries).toHaveLength(1);
  });

  it("keeps a lead it couldn't read, named for review, with the email excerpt", async () => {
    store.inbound.set("email-2", { id: "email-2", subject: "Booking", inquiryId: null });
    await recordMarketplaceLead(ctx(systemActor("inbound-email")), {
      inboundEmailId: "email-2",
      lead: { ...lead, name: null, boatName: null, message: null, threadUrl: null },
      method: "FAILED",
      bodyText: "Some unreadable template",
    });
    expect(vi.mocked(findOrCreateCustomer)).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ name: "Boatsetter lead (needs review)" })
    );
    expect(store.inquiries[0].message).toContain("Could not parse automatically");
    expect(store.inquiries[0].message).toContain("Some unreadable template");
    expect(store.outcomes).toEqual([["email-2", "FAILED"]]);
  });
});

describe("storeInboundEmail", () => {
  const email = {
    messageId: "<abc@boatsetter.com>",
    fromAddress: "noreply@boatsetter.com",
    toAddress: "leads@in.kosyachts.com",
    subject: "New inquiry",
    rawHtml: null,
    rawText: "Hi",
  };
  const store1 = () => storeInboundEmail(ctx(systemActor("inbound-email")), email);

  it("stores an email once, and a redelivery ingests again until it became an inquiry", async () => {
    expect(await store1()).toEqual({ inboundEmailId: "email-1", created: true, needsIngest: true });
    // The first ingest timed out (PENDING) or failed: the redelivery is the retry.
    expect(await store1()).toEqual({
      inboundEmailId: "email-1",
      created: false,
      needsIngest: true,
    });
    store.stored[0].parseStatus = "FAILED";
    expect((await store1()).needsIngest).toBe(true);
    store.stored[0].parseStatus = "IGNORED";
    expect((await store1()).needsIngest).toBe(false);
    Object.assign(store.stored[0], { parseStatus: "PARSED", inquiryId: "inq-9" });
    expect(await store1()).toEqual({
      inboundEmailId: "email-1",
      created: false,
      needsIngest: false,
    });
    expect(store.stored).toHaveLength(1);
  });
});
