import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

/** Reply on a trip, and the send it shares with a lead's, with the trip and the customer stubbed. */
const store = vi.hoisted(() => ({
  sent: [] as Record<string, unknown>[],
  events: [] as Record<string, unknown>[],
  trip: { id: "t-1", number: 1042, customerId: "c-1", hiddenUntilPaid: false, stage: "CONFIRMED" },
  customer: {
    id: "c-1",
    name: "Maria Alvarez",
    email: "maria@example.com" as string | null,
    phone: "+13055550118" as string | null,
    smsConsentAt: null as Date | null,
    smsOptedOutAt: null as Date | null,
  } as Record<string, unknown> | null,
}));

vi.mock("@/features/messaging/send", () => ({
  sendMessage: async (m: Record<string, unknown>) => {
    store.sent.push(m);
    return "sent";
  },
}));
vi.mock("@/features/trips/queries/trips.writes", () => ({ lockTrip: async () => store.trip }));
vi.mock("@/features/customers/queries/customers.reads", () => ({ getCustomer: async () => store.customer }));
vi.mock("@/features/history/log", () => ({
  logEvent: async (_ctx: unknown, e: Record<string, unknown>) => {
    store.events.push(e);
    return `event-${store.events.length}`;
  },
}));
vi.mock("@/features/history/queries/events.reads", () => ({
  hasReplyWithKey: async (_q: unknown, _s: unknown, key: string) =>
    store.events.some((e) => (e.data as { replyKey?: string } | undefined)?.replyKey === key),
}));
// The helpers' module reaches the database client through its other imports: never used here.
vi.mock("@/database/client", () => ({ db: {} }));

const { replyToTripGuest } = await import("./reply-to-trip-guest");
const { assertReachable, queueReply, replyText, REPLY_MAX } = await import("./queue-reply");

const now = new Date("2026-11-05T15:00:00Z");
let effects: (() => Promise<unknown>)[] = [];
const ctx = (actor: Actor): Ctx => ({ tx: {} as Tx, actor, now, after: (e) => void effects.push(e) });
const runEffects = async () => {
  for (const e of effects) await e();
  effects = [];
};
const admin: Actor = { kind: "STAFF", userId: "u-1", roles: ["admin"] };
const captain: Actor = { kind: "STAFF", userId: "u-2", roles: ["captain"] };
const guest = { customerId: "c-1", name: "Maria Alvarez", email: "maria@example.com", phone: "+13055550118", canText: true };

beforeEach(() => {
  store.sent = [];
  store.events = [];
  store.trip = { id: "t-1", number: 1042, customerId: "c-1", hiddenUntilPaid: false, stage: "CONFIRMED" };
  store.customer = {
    id: "c-1",
    name: "Maria Alvarez",
    email: "maria@example.com",
    phone: "+13055550118",
    smsConsentAt: null,
    smsOptedOutAt: null,
  };
  effects = [];
});

describe("the reply's words and who can get it", () => {
  it("trims the words, refuses none, and keeps a text short", () => {
    expect(replyText("  Hi  ", "EMAIL")).toBe("Hi");
    expect(() => replyText("   ", "CALL")).toThrow("Write your reply first.");
    expect(replyText("x".repeat(REPLY_MAX.SMS), "SMS")).toHaveLength(REPLY_MAX.SMS);
    expect(() => replyText("x".repeat(REPLY_MAX.SMS + 1), "SMS")).toThrow(InvalidFields);
    expect(replyText("x".repeat(REPLY_MAX.SMS + 1), "EMAIL")).toHaveLength(REPLY_MAX.SMS + 1);
  });

  it("an email needs an address; a text a phone and consent, in words a person reads", () => {
    expect(() => assertReachable("EMAIL", guest)).not.toThrow();
    expect(() => assertReachable("SMS", guest)).not.toThrow();
    expect(() => assertReachable("EMAIL", { ...guest, email: null })).toThrow("Maria has no email address.");
    expect(() => assertReachable("SMS", { ...guest, phone: null })).toThrow("Maria has no phone number.");
    expect(() => assertReachable("SMS", { ...guest, canText: false })).toThrow(
      "Maria hasn't agreed to texts. Send an email instead."
    );
    expect(() => assertReachable("EMAIL", { ...guest, name: " ", email: null })).toThrow("The guest has no email address.");
  });

  it("queues one message after commit: the email keyed on the event, a text per number with consent asked", async () => {
    const c = ctx(admin);
    const links = { customerId: "c-1", tripId: "t-1" };
    queueReply(c, { channel: "EMAIL", guest, text: "Hi", tripRef: "KOS-1042", links, key: "reply:t-1:e-1" });
    queueReply(c, { channel: "SMS", guest, text: "Hi", tripRef: null, links, key: "reply:t-1:e-2" });
    queueReply(c, { channel: "SMS", guest: { ...guest, phone: null }, text: "Hi", tripRef: null, links, key: "k" });
    expect(store.sent).toHaveLength(0);
    await runEffects();
    expect(store.sent).toEqual([
      {
        dedupeKey: "reply:t-1:e-1",
        channel: "EMAIL",
        template: "guest.reply",
        data: { text: "Hi", tripRef: "KOS-1042" },
        to: { address: "maria@example.com", name: "Maria Alvarez" },
        audience: "guest",
        links,
      },
      {
        dedupeKey: "reply:t-1:e-2:to:+13055550118",
        channel: "SMS",
        template: "guest.reply",
        data: { text: "Hi", tripRef: null },
        to: { address: "+13055550118", name: "Maria Alvarez" },
        audience: "guest",
        links,
        requireConsent: "sms",
      },
    ]);
  });
});

describe("replyToTripGuest", () => {
  it("logs the words on the trip and emails the guest after commit", async () => {
    await replyToTripGuest(ctx(admin), { tripId: "t-1", channel: "EMAIL", text: " Your captain is Dan. " });
    expect(store.events).toEqual([
      {
        tripId: "t-1",
        customerId: "c-1",
        type: "contact.logged",
        summary: "Emailed the guest",
        content: "Your captain is Dan.",
        contactMethod: "EMAIL",
        data: { template: "guest.reply", channel: "EMAIL" },
      },
    ]);
    await runEffects();
    expect(store.sent).toEqual([
      expect.objectContaining({
        dedupeKey: "reply:t-1:event-1",
        data: { text: "Your captain is Dan.", tripRef: "KOS-1042" },
        links: { customerId: "c-1", tripId: "t-1" },
      }),
    ]);
  });

  it("sends once per reply key: a double submit or a retried action changes nothing", async () => {
    const reply = { tripId: "t-1", channel: "EMAIL" as const, text: "See you Saturday", replyKey: "key-12345678" };
    await replyToTripGuest(ctx(admin), reply);
    await replyToTripGuest(ctx(admin), reply);
    expect(store.events).toHaveLength(1);
    expect(store.events[0].data).toEqual({ template: "guest.reply", channel: "EMAIL", replyKey: "key-12345678" });
    await runEffects();
    expect(store.sent).toEqual([expect.objectContaining({ dedupeKey: "reply:t-1:key-12345678" })]);
  });

  it("texts only a guest who agreed and hasn't sent STOP", async () => {
    await expect(replyToTripGuest(ctx(admin), { tripId: "t-1", channel: "SMS", text: "Hi" })).rejects.toThrow(
      /agreed to texts/
    );
    store.customer = { ...store.customer, smsConsentAt: now, smsOptedOutAt: now };
    await expect(replyToTripGuest(ctx(admin), { tripId: "t-1", channel: "SMS", text: "Hi" })).rejects.toThrow(
      /agreed to texts/
    );
    store.customer = { ...store.customer, smsOptedOutAt: null };
    await replyToTripGuest(ctx(admin), { tripId: "t-1", channel: "SMS", text: "Hi" });
    expect(store.events.at(-1)).toMatchObject({ summary: "Texted the guest", contactMethod: "SMS" });
    expect(store.sent).toHaveLength(0);
  });

  it("needs trip:edit, a visible trip and its guest", async () => {
    await expect(replyToTripGuest(ctx(captain), { tripId: "t-1", channel: "EMAIL", text: "Hi" })).rejects.toBeInstanceOf(
      AccessDenied
    );
    store.customer = null;
    await expect(replyToTripGuest(ctx(admin), { tripId: "t-1", channel: "EMAIL", text: "Hi" })).rejects.toThrow(
      "That trip's guest doesn't exist."
    );
    store.trip = { ...store.trip, hiddenUntilPaid: true };
    await expect(replyToTripGuest(ctx(admin), { tripId: "t-1", channel: "EMAIL", text: "Hi" })).rejects.toThrow(
      /still in checkout/
    );
  });
});
