import { describe, expect, it } from "vitest";
import { toSessionUser } from "@/shared/lib/auth/session-user";
import {
  chatAccess,
  chatAuthor,
  chatViewer,
  chatWriteRefusal,
  inboxAccess,
  READ_ONLY,
  TEAM_ONLY,
} from "./chat-access";

/** The chat's view of a login with these roles, as a real sign-in builds it. */
const viewerOf = (id: string, role: string) =>
  chatViewer(
    toSessionUser({ id, email: `${id}@example.com`, name: id, emailVerified: true, role }, false)
  );

const admin = viewerOf("admin", "admin");
const superAdmin = viewerOf("super", "admin,superadmin");
const broker = viewerOf("broker", "broker");
const guest = viewerOf("guest", "customer");
const otherGuest = viewerOf("other", "customer");

describe("chatViewer", () => {
  it("puts staff (portal:admin) on every trip's team side, and a broker on their own", () => {
    expect(admin).toEqual({ userId: "admin", team: true, everyTrip: true });
    expect(superAdmin).toEqual({ userId: "super", team: true, everyTrip: true });
    expect(viewerOf("s", "superadmin")).toMatchObject({ team: true, everyTrip: true });
    expect(broker).toEqual({ userId: "broker", team: true, everyTrip: false });
  });

  it("puts Operations and Finance on every trip's team side, and keeps Marketing off it", () => {
    expect(viewerOf("o", "ops")).toEqual({ userId: "o", team: true, everyTrip: true });
    expect(viewerOf("f", "finance")).toEqual({ userId: "f", team: true, everyTrip: true });
    expect(viewerOf("m", "marketing")).toEqual({ userId: "m", team: false, everyTrip: false });
    expect(inboxAccess(viewerOf("o", "ops"), "team")).toEqual({ ok: true });
    expect(inboxAccess(viewerOf("m", "marketing"), "team")).toMatchObject({ status: 403 });
    expect(chatAuthor({ kind: "STAFF", userId: "o", roles: ["ops"] }, "team")).toBe("o");
    expect(chatAuthor({ kind: "STAFF", userId: "m", roles: ["marketing"] }, "team")).toBeNull();
  });

  it("lets Finance read the team's side, never write there or mark it read (no trip:send)", () => {
    expect(inboxAccess(viewerOf("f", "finance"), "team")).toEqual({ ok: true });
    expect(chatAuthor({ kind: "STAFF", userId: "f", roles: ["finance"] }, "team")).toBeNull();
    // They're the KOS team, so they're told they only read it, not that it's the team's.
    const finance = { kind: "STAFF", userId: "f", roles: ["finance"] } as const;
    expect(chatWriteRefusal(finance, "team")).toBe(READ_ONLY);
    expect(chatWriteRefusal({ kind: "GUEST", userId: "g" }, "team")).toBe(TEAM_ONLY);
    expect(chatWriteRefusal({ kind: "STAFF", userId: "m", roles: ["marketing"] }, "team")).toBe(
      TEAM_ONLY
    );
    // Admins, super admins, Operations and brokers write there, as before.
    for (const roles of [["admin"], ["admin", "superadmin"], ["ops"], ["broker"]] as const) {
      expect(
        chatAuthor({ kind: "STAFF", userId: "x", roles: [...roles] }, "team"),
        roles.join()
      ).toBe("x");
    }
  });

  it("keeps guests, captains and crew off the team's side", () => {
    for (const role of ["customer", "captain", "crew", "captain,crew"]) {
      expect(viewerOf("x", role), role).toMatchObject({ team: false, everyTrip: false });
    }
  });

  it("needs the portal and the trips together: a role that sees trips but isn't staff stays on its own", () => {
    // What the door reads from the session: staff without trip:view (none today) aren't on the team.
    expect(
      chatViewer({ id: "x", roles: ["customer"], isStaff: true, isBroker: false })
    ).toMatchObject({ team: false, everyTrip: false });
    expect(
      chatViewer({ id: "x", roles: ["admin"], isStaff: false, isBroker: false })
    ).toMatchObject({ team: false, everyTrip: false });
  });
});

/** A broker's client's trip, assigned to the broker, with the guest signed up. */
const trip = { guestUserId: "guest", assigneeUserId: "broker", hidden: false, draft: false };
const kosTrip = { guestUserId: "guest", assigneeUserId: "admin", hidden: false, draft: false };
const NOT_FOUND = { ok: false, status: 404, message: "That trip doesn't exist." };

describe("chatAccess", () => {
  it("lets admins and super admins in as the team on any trip", () => {
    for (const staff of [admin, superAdmin]) {
      expect(chatAccess(staff, "team", trip)).toEqual({ ok: true });
      expect(chatAccess(staff, "team", { ...trip, assigneeUserId: null })).toEqual({ ok: true });
    }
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
    expect(inboxAccess(superAdmin, "team")).toEqual({ ok: true });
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
