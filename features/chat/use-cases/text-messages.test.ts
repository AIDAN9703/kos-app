import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";

/** The two halves of a trip's thread by text: the guest's text in, the team's answer back. */
const m = vi.hoisted(() => ({
  /** textBackTo's answer: the guest whose newest line came by text. */
  textBackTo: vi.fn(),
  insertMessage: vi.fn(),
  markNudged: vi.fn(),
  setReadMark: vi.fn(),
  sendMessage: vi.fn(),
}));

vi.mock("../queries/chat.reads", () => ({ textBackTo: m.textBackTo }));
vi.mock("../queries/chat.writes", () => ({
  ensureConversation: async () => "conv-1",
  insertMessage: m.insertMessage,
  touchConversation: async () => {},
  markNudged: m.markNudged,
  setReadMark: m.setReadMark,
}));
vi.mock("@/features/messaging/send", () => ({ sendMessage: m.sendMessage }));

const { lineIdOf, receiveTextMessage } = await import("./receive-text-message");
const { sendChatMessage } = await import("./send-chat-message");

const now = new Date("2026-12-23T15:00:00Z");
const tx = { name: "tx" } as unknown as Tx;
const after: (() => unknown)[] = [];
const ctx = (actor: Actor): Ctx => ({ tx, actor, now, after: (fn) => void after.push(fn) });
const robin: Actor = { kind: "STAFF", userId: "staff-robin", roles: ["admin"] };

beforeEach(() => {
  vi.clearAllMocks();
  after.length = 0;
  m.insertMessage.mockResolvedValue({ txid: "7" });
  m.textBackTo.mockResolvedValue(null);
});

describe("receiveTextMessage", () => {
  const text = {
    tripId: "trip-1",
    sid: "SM0123456789ABCDEF0123456789abcdef",
    body: "Can we bring a cake?",
  };

  it("is the guest's line on the thread, under Twilio's id, and nobody is nudged again", async () => {
    expect(await receiveTextMessage(ctx(systemActor("twilio-inbound")), text)).toBe(true);
    expect(m.insertMessage).toHaveBeenCalledExactlyOnceWith(tx, {
      id: "01234567-89ab-cdef-0123-456789abcdef",
      conversationId: "conv-1",
      sender: "GUEST",
      authorUserId: null,
      body: "Can we bring a cake?",
      byText: true,
      at: now,
    });
    expect(m.markNudged).toHaveBeenCalledExactlyOnceWith(tx, "conv-1", "team", now, now);
  });

  it("is saved once: the same id again changes nothing", async () => {
    m.insertMessage.mockResolvedValue(null);
    expect(await receiveTextMessage(ctx(systemActor("twilio-inbound")), text)).toBe(false);
    expect(m.markNudged).not.toHaveBeenCalled();
    expect(m.setReadMark).not.toHaveBeenCalled();
    expect(lineIdOf("not-a-sid")).toBeUndefined();
  });
});

describe("the team's answer", () => {
  const send = (body = " Yes, of course. ") =>
    sendChatMessage(ctx(robin), { tripId: "trip-1", side: "team", messageId: "msg-1", body });

  it("goes back as a text to a guest who wrote by text, once per line", async () => {
    m.textBackTo.mockResolvedValue({
      customerId: "cust-1",
      name: "Robin",
      phone: "+13055550100",
      tripNumber: 1042,
    });
    expect(await send()).toEqual({ txid: "7" });
    expect(m.insertMessage.mock.calls[0][1]).toMatchObject({
      sender: "TEAM",
      body: "Yes, of course.",
      byText: true,
    });
    // No email tells them to come and read it.
    expect(m.markNudged).toHaveBeenCalledExactlyOnceWith(tx, "conv-1", "guest", now, now);
    // Only once the line is saved for good.
    expect(m.sendMessage).not.toHaveBeenCalled();
    for (const fn of after) await fn();
    expect(m.sendMessage).toHaveBeenCalledExactlyOnceWith({
      dedupeKey: "chat:msg-1:to:+13055550100",
      channel: "SMS",
      template: "guest.reply",
      data: { text: "Yes, of course.", tripRef: "KOS-1042" },
      to: { address: "+13055550100", name: "Robin" },
      audience: "guest",
      links: { customerId: "cust-1", tripId: "trip-1" },
      requireConsent: "sms",
    });
    await expect(send("a".repeat(601))).rejects.toThrow("A text can be 600 characters at most.");
  });

  it("stays on the thread for anyone else, and when the line was already saved", async () => {
    await send();
    expect(m.insertMessage.mock.calls[0][1]).toMatchObject({ byText: false });
    m.textBackTo.mockResolvedValue({ customerId: "c", name: "R", phone: "+1", tripNumber: 1 });
    m.insertMessage.mockResolvedValue(null);
    expect(await send()).toEqual({ txid: null });
    expect(after).toEqual([]);
    expect(m.markNudged).not.toHaveBeenCalled();
  });
});
