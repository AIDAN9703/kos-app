import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({ logEvent: vi.fn() }));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { ownerTeamChangeSummary, recordOwnerTeamChange } = await import("./record-team-change");

const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(), after: () => {} });
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };
const OWNER_ID = "owner-account-1";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("ownerTeamChangeSummary", () => {
  it("says who was invited, changed or joined, and as what", () => {
    expect(
      ownerTeamChangeSummary({ kind: "invited", email: "sam@bayview.test", role: "OWNER" })
    ).toBe("Invited sam@bayview.test as Owner");
    expect(
      ownerTeamChangeSummary({
        kind: "role_changed",
        userId: "u1",
        name: "Kim Lee",
        from: "MANAGER",
        to: "OWNER",
      })
    ).toBe("Kim Lee changed from Manager to Owner");
    expect(
      ownerTeamChangeSummary({ kind: "joined", userId: "u2", name: "Ana Ruiz", role: "MANAGER" })
    ).toBe("Ana Ruiz (a KOS team login) joined as Manager");
  });
});

describe("recordOwnerTeamChange", () => {
  it("logs an invite on the owner, with who sent it", async () => {
    const out = await recordOwnerTeamChange(ctx(admin), {
      ownerAccountId: OWNER_ID,
      change: { kind: "invited", email: "sam@bayview.test", role: "OWNER" },
      needsMembers: true,
    });
    expect(out).toEqual({ logged: true });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.objectContaining({ actor: admin }), {
      ownerAccountId: OWNER_ID,
      type: "owner_account.member_invited",
      summary: "Invited sam@bayview.test as Owner",
      data: { email: "sam@bayview.test", role: "OWNER" },
    });
  });

  it("logs a role change with the role before and after", async () => {
    await recordOwnerTeamChange(ctx(admin), {
      ownerAccountId: OWNER_ID,
      change: { kind: "role_changed", userId: "u1", name: "Kim Lee", from: "MANAGER", to: "OWNER" },
      needsMembers: true,
    });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      ownerAccountId: OWNER_ID,
      type: "owner_account.member_role_changed",
      summary: "Kim Lee changed from Manager to Owner",
      before: { role: "MANAGER" },
      after: { role: "OWNER" },
      data: { userId: "u1" },
    });
  });

  it("logs nothing for a role set to the one they had", async () => {
    const out = await recordOwnerTeamChange(ctx(admin), {
      ownerAccountId: OWNER_ID,
      change: { kind: "role_changed", userId: "u1", name: "Kim Lee", from: "OWNER", to: "OWNER" },
      needsMembers: true,
    });
    expect(out).toEqual({ logged: false });
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("logs someone taken out, with the role they had", async () => {
    const out = await recordOwnerTeamChange(ctx(admin), {
      ownerAccountId: OWNER_ID,
      change: { kind: "removed", userId: "u1", name: "Kim Lee", role: "OWNER" },
      needsMembers: true,
    });
    expect(out).toEqual({ logged: true });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.objectContaining({ actor: admin }), {
      ownerAccountId: OWNER_ID,
      type: "owner_account.member_removed",
      summary: "Removed Kim Lee (Owner)",
      before: { role: "OWNER" },
      data: { userId: "u1" },
    });
  });

  it("logs a KOS team login joining, as that login", async () => {
    await recordOwnerTeamChange(ctx(admin), {
      ownerAccountId: OWNER_ID,
      change: { kind: "joined", userId: "admin-1", name: "Ana Ruiz", role: "MANAGER" },
      needsMembers: false,
    });
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ actor: admin }),
      expect.objectContaining({ type: "owner_account.member_joined" })
    );
  });

  it("refuses a broker, and a join by anyone outside the KOS team", async () => {
    await expect(
      recordOwnerTeamChange(ctx(broker), {
        ownerAccountId: OWNER_ID,
        change: { kind: "invited", email: "x@y.test", role: "MANAGER" },
        needsMembers: false,
      })
    ).rejects.toBeInstanceOf(AccessDenied);
    await expect(
      recordOwnerTeamChange(ctx({ kind: "GUEST", userId: "g1" }), {
        ownerAccountId: OWNER_ID,
        change: { kind: "joined", userId: "g1", name: "Guest", role: "OWNER" },
        needsMembers: false,
      })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });
});
