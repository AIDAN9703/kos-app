import { describe, expect, it } from "vitest";
import {
  awaitingReply,
  isUnread,
  NUDGE_AFTER_MS,
  NUDGE_EVERY_MS,
  nudgeDue,
  unreadBadge,
  unreadSenders,
  unreadTotal,
} from "./unread";

const at = (iso: string) => new Date(iso);
const AT = "2026-11-07T15:00:00Z";

describe("isUnread", () => {
  it("counts the team's messages and the trip's updates for the guest", () => {
    expect(unreadSenders("guest")).toEqual(["TEAM", "UPDATE"]);
    expect(isUnread({ sender: "TEAM", created_at: at(AT) }, "guest", null)).toBe(true);
    expect(isUnread({ sender: "UPDATE", created_at: at(AT) }, "guest", null)).toBe(true);
    expect(isUnread({ sender: "GUEST", created_at: at(AT) }, "guest", null)).toBe(false);
  });

  it("counts only the guest's messages for the team: updates never", () => {
    expect(unreadSenders("team")).toEqual(["GUEST"]);
    expect(isUnread({ sender: "GUEST", created_at: at(AT) }, "team", null)).toBe(true);
    expect(isUnread({ sender: "UPDATE", created_at: at(AT) }, "team", null)).toBe(false);
    expect(isUnread({ sender: "TEAM", created_at: at(AT) }, "team", null)).toBe(false);
  });

  it("counts a line after the side's mark, never one before it or at it", () => {
    const line = { sender: "GUEST" as const, created_at: at(AT) };
    expect(isUnread(line, "team", at("2026-11-07T14:59:59Z"))).toBe(true);
    expect(isUnread(line, "team", at(AT))).toBe(false);
    expect(isUnread(line, "team", at("2026-11-07T16:00:00Z"))).toBe(false);
  });
});

describe("unreadTotal and unreadBadge", () => {
  it("adds the unread across conversations", () => {
    expect(unreadTotal([])).toBe(0);
    expect(unreadTotal([{ unread: 2 }, { unread: 0 }, { unread: 5 }])).toBe(7);
  });

  it("shows nothing at none, the count up to nine, then 9+", () => {
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(1)).toBe("1");
    expect(unreadBadge(9)).toBe("9");
    expect(unreadBadge(10)).toBe("9+");
  });
});

describe("nudgeDue", () => {
  const now = at("2026-11-07T16:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const MINUTE = 60_000;

  it("waits 10 minutes after the oldest line unseen since the last email", () => {
    expect(NUDGE_AFTER_MS).toBe(10 * MINUTE);
    expect(nudgeDue({ oldestUnseenAt: ago(9 * MINUTE), nudgedAt: null }, now)).toBe(false);
    expect(nudgeDue({ oldestUnseenAt: ago(10 * MINUTE), nudgedAt: null }, now)).toBe(true);
  });

  it("sends nothing with nothing unseen: read in time, or already emailed about", () => {
    expect(nudgeDue({ oldestUnseenAt: null, nudgedAt: null }, now)).toBe(false);
    expect(nudgeDue({ oldestUnseenAt: null, nudgedAt: ago(2 * NUDGE_EVERY_MS) }, now)).toBe(false);
  });

  it("emails a side about a trip at most once an hour", () => {
    expect(NUDGE_EVERY_MS).toBe(60 * MINUTE);
    const waiting = ago(30 * MINUTE);
    expect(nudgeDue({ oldestUnseenAt: waiting, nudgedAt: ago(59 * MINUTE) }, now)).toBe(false);
    expect(nudgeDue({ oldestUnseenAt: waiting, nudgedAt: ago(60 * MINUTE) }, now)).toBe(true);
  });
});

describe("awaitingReply", () => {
  it("is the guest's message newest, with the trip's updates after it left aside", () => {
    expect(awaitingReply([{ sender: "GUEST" }, { sender: "TEAM" }])).toBe(true);
    expect(awaitingReply([{ sender: "UPDATE" }, { sender: "GUEST" }])).toBe(true);
    expect(awaitingReply([{ sender: "TEAM" }, { sender: "GUEST" }])).toBe(false);
    expect(awaitingReply([{ sender: "UPDATE" }])).toBe(false);
    expect(awaitingReply([])).toBe(false);
  });
});
