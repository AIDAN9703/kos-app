import { describe, expect, it } from "vitest";
import { chatAccess, chatAuthor, inboxAccess, TEAM_ONLY } from "./chat-access";

const admin = { userId: "admin", isAdmin: true, isBroker: false };
const broker = { userId: "broker", isAdmin: false, isBroker: true };
const guest = { userId: "guest", isAdmin: false, isBroker: false };
const otherGuest = { userId: "other", isAdmin: false, isBroker: false };

/** A broker's client's trip, assigned to the broker, with the guest signed up. */
const trip = { guestUserId: "guest", assigneeUserId: "broker", hidden: false, draft: false };
const kosTrip = { guestUserId: "guest", assigneeUserId: "admin", hidden: false, draft: false };
const NOT_FOUND = { ok: false, status: 404, message: "That trip doesn't exist." };

describe("chatAccess", () => {
  it("lets admins in as the team on any trip", () => {
    expect(chatAccess(admin, "team", trip)).toEqual({ ok: true });
    expect(chatAccess(admin, "team", { ...trip, assigneeUserId: null })).toEqual({ ok: true });
  });

  it("lets a broker in as the team on the trips assigned to them only", () => {
    expect(chatAccess(broker, "team", trip)).toEqual({ ok: true });
    expect(chatAccess(broker, "team", kosTrip)).toEqual(NOT_FOUND);
    expect(chatAccess(broker, "team", { ...trip, assigneeUserId: null })).toEqual(NOT_FOUND);
  });

  it("lets the trip's guest in as the guest on their own trip only", () => {
    expect(chatAccess(guest, "guest", trip)).toEqual({ ok: true });
    expect(chatAccess(otherGuest, "guest", trip)).toEqual(NOT_FOUND);
    // A trip whose customer has no login yet: nobody is its guest.
    expect(chatAccess(guest, "guest", { ...trip, guestUserId: null })).toEqual(NOT_FOUND);
    // An admin is no trip's guest unless it's theirs.
    expect(chatAccess(admin, "guest", trip)).toEqual(NOT_FOUND);
  });

  it("keeps a draft the team hasn't sent from its guest, not from the team", () => {
    const draft = { ...trip, draft: true };
    expect(chatAccess(guest, "guest", draft)).toEqual(NOT_FOUND);
    expect(chatAccess(admin, "team", draft)).toEqual({ ok: true });
    expect(chatAccess(broker, "team", draft)).toEqual({ ok: true });
  });

  it("keeps guests off the team's side: only the KOS team", () => {
    expect(chatAccess(guest, "team", trip)).toEqual({ ok: false, status: 403, message: TEAM_ONLY });
    expect(chatAccess(guest, "team", null)).toMatchObject({ status: 403 });
  });

  it("finds no trip that isn't there, or is still in checkout, for anyone", () => {
    for (const [viewer, side] of [
      [admin, "team"],
      [broker, "team"],
      [guest, "guest"],
    ] as const) {
      expect(chatAccess(viewer, side, null)).toEqual(NOT_FOUND);
      expect(chatAccess(viewer, side, { ...trip, hidden: true })).toEqual(NOT_FOUND);
    }
  });
});

describe("inboxAccess", () => {
  it("gives everyone their own guest inbox", () => {
    for (const viewer of [admin, broker, guest]) {
      expect(inboxAccess(viewer, "guest")).toEqual({ ok: true });
    }
  });

  it("gives every trip's inbox to admins, and the assigned one to admins and brokers", () => {
    expect(inboxAccess(admin, "team")).toEqual({ ok: true });
    expect(inboxAccess(broker, "team")).toEqual({ ok: false, status: 403, message: TEAM_ONLY });
    expect(inboxAccess(broker, "assigned")).toEqual({ ok: true });
    expect(inboxAccess(admin, "assigned")).toEqual({ ok: true });
    expect(inboxAccess(guest, "assigned")).toMatchObject({ status: 403 });
    expect(inboxAccess(guest, "team")).toMatchObject({ status: 403 });
  });
});

describe("chatAuthor", () => {
  it("writes as the team for admins, super admins and brokers, by their login", () => {
    expect(chatAuthor({ kind: "STAFF", userId: "a", roles: ["admin"] }, "team")).toBe("a");
    expect(chatAuthor({ kind: "STAFF", userId: "s", roles: ["superadmin"] }, "team")).toBe("s");
    expect(chatAuthor({ kind: "STAFF", userId: "b", roles: ["broker"] }, "team")).toBe("b");
  });

  it("writes as the guest for a guest", () => {
    expect(chatAuthor({ kind: "GUEST", userId: "g" }, "guest")).toBe("g");
  });

  it("writes for no one on the other side, nor for an owner or the system", () => {
    expect(chatAuthor({ kind: "GUEST", userId: "g" }, "team")).toBeNull();
    expect(chatAuthor({ kind: "STAFF", userId: "a", roles: ["admin"] }, "guest")).toBeNull();
    expect(chatAuthor({ kind: "STAFF", userId: "c", roles: ["captain"] }, "team")).toBeNull();
    expect(
      chatAuthor({ kind: "OWNER", userId: "o", ownerAccountId: "co", role: "OWNER" }, "team")
    ).toBeNull();
    expect(chatAuthor({ kind: "SYSTEM", reason: "test" }, "team")).toBeNull();
  });
});
