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
    ["admin-2", "Ann Admin"],
    ["broker-1", "Bo Broker"],
    ["broker-2", "Cy Broker"],
  ]),
  customer: {
    customerId: "cust-1",
    name: "Maria Lopez",
    email: "maria@example.com" as string | null,
    phone: null as string | null,
    canText: false,
  },
  /** broker-1's own clients (customers linked to their broker record). */
  brokerClients: [] as string[],
  /** How findOrCreateCustomer found the guest. */
  matchedBy: "EMAIL" as "USER" | "EMAIL" | "PHONE" | null,
  nextId: 1,
}));

vi.mock("@/features/inquiries/queries/inquiries.reads", () => ({
  getInquiry: async (_q: unknown, id: string) => {
    const row = store.inquiries.find((i) => i.id === id);
    return row
      ? { ...row, staffName: row.staffUserId ? (store.staff.get(row.staffUserId) ?? null) : null }
      : null;
  },
}));

// Who may be assigned: admin-* are admins, broker-N has the outside broker record brk-N.
vi.mock("@/features/pipeline/queries/assignee.reads", () => ({
  getAssigneeFacts: async (_q: unknown, userId: string) => {
    const name = store.staff.get(userId);
    if (!name) return null;
    const takesWork = userId.startsWith("admin");
    return {
      userId,
      name,
      takesWork,
      brokerId: takesWork ? null : userId.replace("broker", "brk"),
    };
  },
}));

// Who last worked the guest (a marketplace lead's assignee); the DB test covers the read.
vi.mock("@/features/inquiries/queries/lead-activity.reads", () => ({
  lastStaffOfCustomer: async () => null,
}));

vi.mock("@/features/inquiries/queries/inquiries.writes", () => ({
  insertInquiry: async (_tx: unknown, row: Record<string, unknown>) => {
    const id = `inq-${store.nextId++}`;
    const createdAt = row.createdAt as Date;
    store.inquiries.push({
      id,
      status: row.status as InquiryRow["status"],
      source: row.source as InquiryRow["source"],
      websiteForm: (row.websiteForm ?? null) as InquiryRow["websiteForm"],
      customerId: row.customerId as string,
      customerName: store.customer.name,
      customerEmail: store.customer.email,
      customerPhone: store.customer.phone,
      customerCanText: store.customer.canText,
      message: (row.message ?? null) as string | null,
      boatId: null,
      boatName: null,
      boatImage: null,
      regionId: null,
      preferredDate: (row.preferredDate ?? null) as string | null,
      dateFlexible: false,
      preferredTimeOfDay: null,
      durationHours: null,
      durationDays: null,
      guestCount: (row.guestCount ?? null) as number | null,
      occasion: (row.occasion ?? null) as string | null,
      destination: null,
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
    if (!row) throw new AccessDenied("That lead doesn't exist.", 404);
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
    matchedBy: store.matchedBy,
  })),
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({
  getCustomer: async (_q: unknown, id: string) =>
    id === store.customer.customerId
      ? { id, name: store.customer.name, email: store.customer.email }
      : null,
  clientIdsOf: async (_q: unknown, userId: string, ids: string[]) =>
    new Set(userId === "broker-1" ? ids.filter((id) => store.brokerClients.includes(id)) : []),
  getClientBroker: async (_q: unknown, customerId: string) =>
    store.brokerClients.includes(customerId)
      ? { brokerId: "brk-1", userId: "broker-1", name: "Bo Broker" }
      : null,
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
vi.mock("@/features/history/queries/events.reads", () => ({
  hasReplyWithKey: async (_q: unknown, _s: unknown, key: string) =>
    store.events.some((e) => (e.data as { replyKey?: string } | undefined)?.replyKey === key),
}));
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
  reopenInquiry,
  replyToLead,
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
  store.customer = {
    customerId: "cust-1",
    name: "Maria Lopez",
    email: "maria@example.com",
    phone: null,
    canText: false,
  };
  store.brokerClients = [];
  store.matchedBy = "EMAIL";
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
    source: "WEBSITE",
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
      source: "WEBSITE",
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

  it("puts no budget in the team's alert, only where to see it (staff roles spec 11)", async () => {
    await submitInquiry(ctx(site), {
      contact,
      source: "WEBSITE",
      websiteForm: "HOME",
      message: "A sunset cruise for eight",
      guestCount: 8,
      budgetCents: 150_000,
    });
    await runEffects();
    expect(store.inquiries[0].budgetCents).toBe(150_000);
    expect(store.alerts[0]).toMatchObject({ kind: "new_inquiry", figures: "lead" });
    expect(JSON.stringify(store.alerts[0])).not.toMatch(/\$|1,500|150000|Budget/);
  });

  it("gives a staff-logged inquiry to its logger, and to someone else only with inquiry:assign", async () => {
    expect((await newInquiry(admin, { source: "PHONE", websiteForm: null })).staffUserId).toBe(
      "admin-1"
    );
    await expect(
      submitInquiry(ctx(broker), { contact, source: "PHONE", staffUserId: "broker-2" })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect((await newInquiry(admin, { staffUserId: "admin-2" })).staffUserId).toBe("admin-2");
  });

  it("gives a broker's client's lead to their broker, from staff or a form matched by email", async () => {
    store.brokerClients = ["cust-1"];
    expect((await newInquiry(broker, { source: "PHONE", websiteForm: null })).staffUserId).toBe(
      "broker-1"
    );
    // The team hears of the broker's own lead, naming them; the broker doesn't.
    expect(store.alerts.at(-1)).toMatchObject({
      kind: "new_inquiry",
      madeBy: "broker-1",
      lines: expect.arrayContaining([{ label: "Added by", value: "Bo Broker" }]),
    });
    expect((await newInquiry(admin, { source: "INSTAGRAM", websiteForm: null })).staffUserId).toBe(
      "broker-1"
    );
    expect(store.alerts.at(-1)).toMatchObject({
      madeBy: "admin-1",
      lines: expect.arrayContaining([{ label: "Added by", value: null }]),
    });
    expect((await newInquiry(site)).staffUserId).toBe("broker-1");
    // A phone alone could be a stranger's; a marketplace's lead is KOS's.
    store.matchedBy = "PHONE";
    expect((await newInquiry(site)).staffUserId).toBeNull();
    store.matchedBy = "EMAIL";
    expect(
      (await newInquiry(site, { source: "BOATSETTER", websiteForm: null })).staffUserId
    ).toBeNull();
    // Only a super admin gives it to someone else.
    await expect(
      submitInquiry(ctx(admin), { contact, source: "PHONE", staffUserId: "admin-2" })
    ).rejects.toBeInstanceOf(AccessDenied);
    const superAdmin: Actor = { kind: "STAFF", userId: "admin-2", roles: ["admin", "superadmin"] };
    expect((await newInquiry(superAdmin, { staffUserId: "admin-1" })).staffUserId).toBe("admin-1");
  });

  it("refuses a broker a marketplace's lead, even for their own client", async () => {
    store.brokerClients = ["cust-1"];
    await expect(submitInquiry(ctx(broker), { contact, source: "BOATSETTER" })).rejects.toThrow(
      "Only the KOS team can log a marketplace trip."
    );
    expect(store.inquiries).toHaveLength(0);
    expect((await newInquiry(admin, { source: "BOATSETTER", websiteForm: null })).staffUserId).toBe(
      "admin-1"
    );
  });

  it("refuses a broker a lead for a guest who isn't their client", async () => {
    await expect(submitInquiry(ctx(broker), { contact, source: "PHONE" })).rejects.toThrow(
      "Only the KOS team can do that."
    );
    expect(store.inquiries).toHaveLength(0);
  });

  it("gives an inquiry only to an admin or the guest's own broker, and lets no form choose", async () => {
    await expect(
      submitInquiry(ctx(admin), { contact, source: "PHONE", staffUserId: "guest-9" })
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      submitInquiry(ctx(admin), { contact, source: "PHONE", staffUserId: "broker-2" })
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      submitInquiry(ctx(site), { contact, source: "WEBSITE", staffUserId: "broker-2" })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(store.inquiries).toHaveLength(0);
  });

  it("logs one staff already answered as REPLIED, with no acknowledgement", async () => {
    const inquiry = await newInquiry(admin, {
      source: "INSTAGRAM",
      websiteForm: null,
      alreadyReplied: true,
    });
    expect(inquiry).toMatchObject({ status: "REPLIED", firstRepliedAt: now });
    expect(store.sent).toHaveLength(0);
    expect(store.alerts).toHaveLength(1);
  });

  it("doesn't email a marketplace lead directly, nor a customer with no email", async () => {
    await newInquiry(site, { source: "BOATSETTER", websiteForm: null });
    store.customer.email = null;
    await newInquiry(site);
    expect(store.sent).toHaveLength(0);
    expect(store.alerts).toHaveLength(2);
  });

  it("saves a lead for a person staff picked (Save lead), and refuses a pick from a form or nobody at all", async () => {
    vi.mocked(findOrCreateCustomer).mockClear();
    const out = await submitInquiry(ctx(admin), {
      customerId: "cust-1",
      source: "PHONE",
      alreadyReplied: true,
    });
    expect(out).toEqual({ inquiryId: expect.any(String), customerId: "cust-1" });
    expect(findOrCreateCustomer).not.toHaveBeenCalled();
    expect(store.inquiries.at(-1)).toMatchObject({ status: "REPLIED", staffUserId: "admin-1" });
    expect(store.events.at(-1)).toMatchObject({
      type: "inquiry.received",
      data: expect.objectContaining({ contact: null }),
    });
    await expect(
      submitInquiry(ctx(broker), { customerId: "cust-404", source: "PHONE" })
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      submitInquiry(ctx(site), { customerId: "cust-1", source: "WEBSITE" })
    ).rejects.toBeInstanceOf(AccessDenied);
    await expect(submitInquiry(ctx(broker), { source: "PHONE" })).rejects.toBeInstanceOf(
      InvalidFields
    );
  });

  it("lets a broker pick only their own client, as if anyone else's isn't there", async () => {
    const pick = () => submitInquiry(ctx(broker), { customerId: "cust-1", source: "PHONE" });
    await expect(pick()).rejects.toBeInstanceOf(InvalidFields);
    store.brokerClients = ["cust-1"];
    expect((await pick()).customerId).toBe("cust-1");
    expect(store.inquiries.at(-1)?.staffUserId).toBe("broker-1");
  });

  it("refuses bad numbers and dates per field", async () => {
    await expect(
      submitInquiry(ctx(site), { contact, source: "WEBSITE", guestCount: 0 })
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      submitInquiry(ctx(site), { contact, source: "WEBSITE", preferredDate: "next week" })
    ).rejects.toBeInstanceOf(InvalidFields);
  });

  it("links the stored email it came from", async () => {
    const inquiry = await newInquiry(site, {
      source: "GETMYBOAT",
      websiteForm: null,
      inboundEmailId: "email-1",
    });
    expect(store.links).toEqual([["email-1", inquiry.id]]);
  });
});

describe("claim and assign", () => {
  it("claims an unassigned inquiry; a second claimer gets a conflict", async () => {
    const inquiry = await newInquiry();
    await claimInquiry(ctx(admin), { inquiryId: inquiry.id });
    await claimInquiry(ctx(admin), { inquiryId: inquiry.id });
    expect(inquiry.staffUserId).toBe("admin-1");
    expect(store.events.filter((e) => e.type === "inquiry.claimed")).toHaveLength(1);
    const second: Actor = { kind: "STAFF", userId: "admin-2", roles: ["admin"] };
    await expect(claimInquiry(ctx(second), { inquiryId: inquiry.id })).rejects.toBeInstanceOf(
      ConflictError
    );
  });

  it("leaves claiming to the team", async () => {
    const inquiry = await newInquiry();
    await expect(claimInquiry(ctx(broker), { inquiryId: inquiry.id })).rejects.toBeInstanceOf(
      AccessDenied
    );
    expect(inquiry.staffUserId).toBeNull();
  });

  it("assigns only to an admin or the guest's own broker, needs inquiry:assign, and unassigns with null", async () => {
    const inquiry = await newInquiry();
    await expect(
      assignInquiry(ctx(broker), { inquiryId: inquiry.id, staffUserId: "broker-1" })
    ).rejects.toBeInstanceOf(AccessDenied);
    await expect(
      assignInquiry(ctx(admin), { inquiryId: inquiry.id, staffUserId: "guest-9" })
    ).rejects.toBeInstanceOf(InvalidFields);
    // KOS's guest: no broker, not even by a super admin.
    await expect(
      assignInquiry(ctx(admin), { inquiryId: inquiry.id, staffUserId: "broker-2" })
    ).rejects.toBeInstanceOf(InvalidFields);
    await assignInquiry(ctx(admin), { inquiryId: inquiry.id, staffUserId: "admin-2" });
    expect(inquiry.staffUserId).toBe("admin-2");
    await assignInquiry(ctx(admin), { inquiryId: inquiry.id, staffUserId: null });
    expect(inquiry.staffUserId).toBeNull();
    expect(store.events.filter((e) => e.type === "inquiry.assigned").map((e) => e.summary)).toEqual(
      ["Inquiry assigned to Ann Admin", "Inquiry unassigned"]
    );
  });

  it("moves a broker's client's lead to or from their broker only for a super admin", async () => {
    store.brokerClients = ["cust-1"];
    const inquiry = await newInquiry(broker, { source: "PHONE", websiteForm: null });
    await expect(
      assignInquiry(ctx(admin), { inquiryId: inquiry.id, staffUserId: "admin-1" })
    ).rejects.toThrow("Only a super admin can move a trip or lead to or from a broker.");
    const superAdmin: Actor = { kind: "STAFF", userId: "admin-2", roles: ["admin", "superadmin"] };
    await assignInquiry(ctx(superAdmin), { inquiryId: inquiry.id, staffUserId: "admin-1" });
    expect(inquiry.staffUserId).toBe("admin-1");
    await expect(
      assignInquiry(ctx(admin), { inquiryId: inquiry.id, staffUserId: "broker-1" })
    ).rejects.toBeInstanceOf(AccessDenied);
    await assignInquiry(ctx(superAdmin), { inquiryId: inquiry.id, staffUserId: "broker-1" });
    expect(inquiry.staffUserId).toBe("broker-1");
  });
});

describe("reply, note, close, reopen", () => {
  it("an email reply claims an unassigned lead, marks it Replied, stamps the first reply and sends after commit", async () => {
    const inquiry = await newInquiry();
    store.sent = [];
    await replyToLead(ctx(admin), {
      inquiryId: inquiry.id,
      how: "EMAIL",
      text: "  Kismet is free that day.  ",
    });
    expect(inquiry).toMatchObject({
      status: "REPLIED",
      firstRepliedAt: now,
      staffUserId: "admin-1",
    });
    expect(store.events.map((e) => e.type).slice(-2)).toEqual([
      "inquiry.claimed",
      "inquiry.replied",
    ]);
    const replied = store.events.at(-1)!;
    expect(replied).toMatchObject({
      summary: "Replied by email",
      content: "Kismet is free that day.",
      contactMethod: "EMAIL",
      before: { status: "NEW" },
      after: { status: "REPLIED" },
    });
    expect(store.sent).toHaveLength(0);
    await runEffects();
    expect(store.sent).toEqual([
      expect.objectContaining({
        dedupeKey: `reply:${inquiry.id}:event-${store.events.length}`,
        channel: "EMAIL",
        template: "guest.reply",
        data: { text: "Kismet is free that day.", tripRef: null },
        to: { address: "maria@example.com", name: "Maria Lopez" },
        audience: "guest",
        links: { customerId: "cust-1", inquiryId: inquiry.id },
      }),
    ]);
  });

  it("sends once per reply key, and refuses a lead someone else claimed after the door looked", async () => {
    store.brokerClients = ["cust-1"];
    const inquiry = await newInquiry(broker, { source: "PHONE", websiteForm: null });
    store.sent = [];
    const reply = {
      inquiryId: inquiry.id,
      how: "EMAIL" as const,
      text: "Kismet is free",
      replyKey: "key-12345678",
    };
    await replyToLead(ctx(broker), reply);
    await replyToLead(ctx(broker), reply);
    expect(store.events.filter((e) => e.type === "inquiry.replied")).toHaveLength(1);
    await runEffects();
    expect(store.sent.map((m) => m.dedupeKey)).toEqual([`reply:${inquiry.id}:key-12345678`]);

    const taken = await newInquiry();
    taken.staffUserId = "broker-2";
    await expect(
      replyToLead(ctx(broker), { inquiryId: taken.id, how: "EMAIL", text: "Hi" })
    ).rejects.toMatchObject({ status: 404 });
    // An admin may answer anyone's.
    await replyToLead(ctx(admin), { inquiryId: taken.id, how: "EMAIL", text: "Hi" });
    expect(taken.staffUserId).toBe("broker-2");
  });

  it("refuses a broker a lead nobody has yet, as if it weren't there", async () => {
    const inquiry = await newInquiry();
    await expect(
      replyToLead(ctx(broker), { inquiryId: inquiry.id, how: "CALL", text: "Called" })
    ).rejects.toMatchObject({ status: 404 });
    expect(inquiry).toMatchObject({ staffUserId: null, firstRepliedAt: null });
  });

  it("a later reply keeps the first reply's time and the assignee; a call is logged and sends nothing", async () => {
    const inquiry = await newInquiry();
    await replyToLead(ctx(admin), {
      inquiryId: inquiry.id,
      how: "CALL",
      text: "Called, sent options",
    });
    expect(inquiry).toMatchObject({
      status: "REPLIED",
      firstRepliedAt: now,
      staffUserId: "admin-1",
    });
    await runEffects();
    expect(store.sent.filter((m) => m.template === "guest.reply")).toHaveLength(0);
    const later = new Date(now.getTime() + 3_600_000);
    const another: Actor = { kind: "STAFF", userId: "admin-2", roles: ["admin"] };
    await replyToLead(
      { ...ctx(another), now: later },
      { inquiryId: inquiry.id, how: "EMAIL", text: "Follow-up" }
    );
    expect(inquiry.firstRepliedAt).toEqual(now);
    expect(inquiry.staffUserId).toBe("admin-1");
    expect(store.events.filter((e) => e.type === "inquiry.replied").map((e) => e.summary)).toEqual([
      "Replied by phone",
      "Replied by email",
    ]);
    expect(store.events.filter((e) => e.type === "inquiry.claimed")).toHaveLength(1);
  });

  it("texts only a guest who agreed to texts, and refuses a blank or missing channel", async () => {
    const inquiry = await newInquiry();
    await expect(
      replyToLead(ctx(admin), { inquiryId: inquiry.id, how: "SMS", text: "Hi" })
    ).rejects.toBeInstanceOf(InvalidFields);
    store.customer = { ...store.customer, phone: "+13055550100", canText: false };
    const second = await newInquiry();
    await expect(
      replyToLead(ctx(admin), { inquiryId: second.id, how: "SMS", text: "Hi" })
    ).rejects.toThrow(/agreed to texts/);
    store.customer = { ...store.customer, canText: true };
    const third = await newInquiry();
    store.sent = [];
    await replyToLead(ctx(admin), { inquiryId: third.id, how: "SMS", text: "Hi Maria" });
    await runEffects();
    expect(store.sent).toEqual([
      expect.objectContaining({
        channel: "SMS",
        template: "guest.reply",
        to: { address: "+13055550100", name: "Maria Lopez" },
        requireConsent: "sms",
      }),
    ]);
    expect((store.sent[0].dedupeKey as string).endsWith(":to:+13055550100")).toBe(true);
    await expect(
      replyToLead(ctx(admin), { inquiryId: third.id, how: "EMAIL", text: "   " })
    ).rejects.toBeInstanceOf(InvalidFields);
    store.customer = { ...store.customer, email: null };
    const fourth = await newInquiry(site, {
      contact: { name: "No Email", phone: "+13055550100", source: "inquiry" },
    });
    await expect(
      replyToLead(ctx(admin), { inquiryId: fourth.id, how: "EMAIL", text: "Hi" })
    ).rejects.toThrow(/no email/);
  });

  it("refuses a converted lead and leaves a closed one closed", async () => {
    const inquiry = await newInquiry();
    inquiry.status = "CONVERTED";
    await expect(
      replyToLead(ctx(admin), { inquiryId: inquiry.id, how: "CALL", text: "x" })
    ).rejects.toBeInstanceOf(StageError);
    const closed = await newInquiry();
    await closeInquiry(ctx(admin), { inquiryId: closed.id, reason: "NO_ANSWER" });
    await replyToLead(ctx(admin), { inquiryId: closed.id, how: "CALL", text: "Tried once more" });
    expect(closed).toMatchObject({ status: "CLOSED", firstRepliedAt: now });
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
  it("creates the trip for the inquiry's customer, and marks it CONVERTED", async () => {
    store.brokerClients = ["cust-1"];
    const inquiry = await newInquiry(broker, {
      source: "PHONE",
      websiteForm: null,
      occasion: "Birthday",
    });
    createTrip.mockResolvedValue({ tripId: "trip-1", number: 1042, warnings: [] });
    const trip = { boats: [], source: "PHONE" as const };
    expect(await convertInquiry(ctx(broker), { inquiryId: inquiry.id, trip })).toEqual({
      tripId: "trip-1",
      number: 1042,
    });
    expect(createTrip).toHaveBeenCalledWith(expect.anything(), {
      boats: [],
      source: "PHONE",
      customer: { customerId: "cust-1" },
      inquiryId: inquiry.id,
      staffUserId: undefined,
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
    source: "BOATSETTER" as const,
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
      source: "BOATSETTER",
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
