import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { systemActor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";

/** Where a text lands, with every lookup it asks replaced. The SQL is checked by the DB tests. */
const m = vi.hoisted(() => ({
  guests: [] as { id: string; name: string; email: string | null }[],
  last: null as Record<string, unknown> | null,
  owner: null as { id: string; name: string } | null,
  trip: null as { id: string; number: number; customerId: string } | null,
  lead: null as { id: string; customerId: string } | null,
  recorded: false,
  saved: true,
  tripForText: vi.fn(),
  receive: vi.fn(),
  consent: vi.fn(),
  logEvent: vi.fn(),
  submitInquiry: vi.fn(),
  alertTeam: vi.fn(),
}));

vi.mock("@/features/chat/use-cases/receive-text-message", () => ({
  receiveTextMessage: m.receive,
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({
  findCustomersByPhone: async () => m.guests,
}));
vi.mock("@/features/customers/queries/customers.writes", () => ({
  lockCustomer: async (_tx: unknown, id: string) => ({ id }),
}));
vi.mock("@/features/customers/use-cases/record-consent", () => ({ applyConsent: m.consent }));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/inquiries/use-cases/submit-inquiry", () => ({
  submitInquiry: m.submitInquiry,
}));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("../queries/inbound-text.reads", () => ({
  lastTextTo: async () => m.last,
  leadForText: async () => m.lead,
  ownerByPhone: async () => m.owner,
  textRecorded: async () => m.recorded,
  tripForText: m.tripForText,
}));

const { recordInboundText } = await import("./record-inbound-text");

const now = new Date("2026-12-23T15:00:00Z");
const after: (() => unknown)[] = [];
const ctx: Ctx = {
  tx: { name: "tx" } as unknown as Tx,
  actor: systemActor("twilio-inbound"),
  now,
  after: (fn) => void after.push(fn),
};
const PHONE = "+13055550100";
const SID = "SM0123456789abcdef0123456789abcdef";
const text = (o: Partial<Parameters<typeof recordInboundText>[1]> = {}) =>
  recordInboundText(ctx, {
    phone: PHONE,
    body: "Can we bring a cake?",
    sid: SID,
    pictures: 0,
    ...o,
  });

const ROBIN = { id: "cust-robin", name: "Robin", email: "robin@example.com" };
const DANA = { id: "cust-dana", name: "Dana", email: null };
const TRIP = { id: "trip-1", number: 1042, customerId: ROBIN.id };
/** What was sent to the team once the text was saved. */
const alerted = async () => {
  for (const fn of after) await fn();
  return m.alertTeam.mock.calls.map(([alert]) => alert);
};

beforeEach(() => {
  vi.clearAllMocks();
  after.length = 0;
  Object.assign(m, { guests: [ROBIN], last: null, owner: null, trip: null, lead: null });
  m.recorded = false;
  m.tripForText.mockImplementation(async () => m.trip);
  m.receive.mockResolvedValue(true);
});

describe("recordInboundText", () => {
  it("lands on the guest's trip, and is a yes to texts back", async () => {
    m.trip = TRIP;
    expect(await text()).toEqual({ landed: "trip" });
    expect(m.receive).toHaveBeenCalledExactlyOnceWith(ctx, {
      tripId: "trip-1",
      sid: SID,
      body: "Can we bring a cake?",
    });
    expect(m.consent).toHaveBeenCalledExactlyOnceWith(
      ctx,
      { id: ROBIN.id },
      { kind: "SMS", given: true, source: "texted KOS" }
    );
    expect(await alerted()).toEqual([
      expect.objectContaining({
        kind: "guest_text",
        subject: "Text from Robin",
        tripId: "trip-1",
        link: "/admin/trips/trip-1#messages",
        dedupeKey: `team:guest_text:${SID}`,
      }),
    ]);
  });

  it("puts who the last text was to first when people share a phone, and counts its pictures", async () => {
    m.guests = [DANA, ROBIN];
    m.last = { customerId: ROBIN.id, tripId: "trip-1", ownerAccountId: null, campaignId: null };
    m.trip = TRIP;
    await text({ body: "", pictures: 2 });
    expect(m.tripForText).toHaveBeenCalledWith(ctx.tx, [ROBIN.id, DANA.id], {
      textedAbout: "trip-1",
      endedSince: new Date("2026-12-16T15:00:00Z"),
    });
    expect(m.receive.mock.calls[0][1].body).toBe("[2 pictures, in Twilio]");
  });

  it("lands on the guest's open lead when there's no trip", async () => {
    m.lead = { id: "lead-1", customerId: ROBIN.id };
    expect(await text()).toEqual({ landed: "lead" });
    expect(m.logEvent).toHaveBeenCalledExactlyOnceWith(
      ctx,
      expect.objectContaining({
        inquiryId: "lead-1",
        customerId: ROBIN.id,
        type: "contact.received",
        content: "Can we bring a cake?",
        contactMethod: "SMS",
        data: { messageSid: SID, phone: PHONE },
      })
    );
    expect(m.consent).toHaveBeenCalledOnce();
  });

  it("becomes a new lead from someone else, known or not", async () => {
    expect(await text()).toEqual({ landed: "new lead" });
    expect(m.submitInquiry.mock.calls[0][1]).toMatchObject({
      contact: { name: "Robin", email: ROBIN.email, smsConsent: { given: true } },
      source: "PHONE",
      message: "Can we bring a cake?",
    });
    m.guests = [];
    await text();
    expect(m.submitInquiry.mock.calls[1][1].contact).toMatchObject({
      name: expect.stringMatching(/^Guest .*555.*0100$/),
      email: null,
      phone: PHONE,
    });
    // The new lead's own alert tells the team.
    expect(await alerted()).toEqual([]);
  });

  it("lands on the owner when we last wrote to them as one, or it's no guest's number", async () => {
    m.owner = { id: "owner-1", name: "Sam" };
    m.trip = TRIP;
    m.last = { customerId: null, tripId: null, ownerAccountId: "owner-1", campaignId: null };
    expect(await text()).toEqual({ landed: "owner" });
    expect(m.logEvent.mock.calls[0][1]).toMatchObject({
      ownerAccountId: "owner-1",
      type: "contact.received",
    });
    expect(m.receive).not.toHaveBeenCalled();
    // An owner who is a guest too, and was last texted as one, is a guest.
    m.last = { customerId: ROBIN.id, tripId: "trip-1", ownerAccountId: null, campaignId: null };
    expect(await text()).toEqual({ landed: "trip" });
    m.guests = [];
    expect(await text()).toEqual({ landed: "owner" });
  });

  it("is no yes to texts when it asks for none, or answers a campaign's text", async () => {
    m.trip = TRIP;
    await text({ body: "please stop texting me", asksToStop: true });
    m.last = { customerId: ROBIN.id, tripId: null, ownerAccountId: null, campaignId: "camp-1" };
    await text();
    m.trip = null;
    await text();
    expect(m.receive).toHaveBeenCalledTimes(2);
    expect(m.consent).not.toHaveBeenCalled();
    expect(m.submitInquiry.mock.calls[0][1].contact).not.toHaveProperty("smsConsent");
  });

  it("passes a bare CANCEL on only when there is a trip it may be about", async () => {
    m.lead = { id: "lead-1", customerId: ROBIN.id };
    expect(await text({ body: "Cancel", tripOnly: true })).toEqual({ landed: "nowhere" });
    m.trip = TRIP;
    expect(await text({ body: "Cancel", tripOnly: true })).toEqual({ landed: "trip" });
    expect(m.consent).not.toHaveBeenCalled();
    expect(m.logEvent).not.toHaveBeenCalled();
    expect(m.submitInquiry).not.toHaveBeenCalled();
  });

  it("is saved once however often Twilio sends it, and an empty one not at all", async () => {
    m.trip = TRIP;
    m.receive.mockResolvedValue(false);
    expect(await text()).toEqual({ landed: "nowhere" });
    m.recorded = true;
    expect(await text()).toEqual({ landed: "nowhere" });
    m.recorded = false;
    expect(await text({ body: "  " })).toEqual({ landed: "nowhere" });
    expect(m.receive).toHaveBeenCalledOnce();
    expect(m.consent).not.toHaveBeenCalled();
    expect(await alerted()).toEqual([]);
  });
});
