import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({
  ensureBrokerForUser: vi.fn(),
  retireBrokerForUser: vi.fn(),
  logEvent: vi.fn(),
}));
vi.mock("@/features/commissions/use-cases/ensure-broker-for-user", () => ({
  ensureBrokerForUser: mocks.ensureBrokerForUser,
}));
vi.mock("@/features/commissions/use-cases/retire-broker-for-user", () => ({
  retireBrokerForUser: mocks.retireBrokerForUser,
}));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { recordRoleChange } = await import("./record-role-change");

const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(), after: () => {} });
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("recordRoleChange", () => {
  it("logs who granted admin, with the roles before and after, on the person", async () => {
    const out = await recordRoleChange(ctx(admin), {
      userId: "user-1",
      before: ["customer"],
      after: ["admin"],
    });
    expect(out).toEqual({ changed: true });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "user-1",
      type: "user.roles_changed",
      summary: "Roles changed: added Admin",
      before: { roles: [] },
      after: { roles: ["admin"] },
    });
    expect(mocks.ensureBrokerForUser).not.toHaveBeenCalled();
  });

  it("makes the broker row when broker is held, and names what was added and removed", async () => {
    await recordRoleChange(ctx(admin), {
      userId: "user-1",
      before: ["admin", "captain"],
      after: ["captain", "broker"],
    });
    expect(mocks.ensureBrokerForUser).toHaveBeenCalledWith(expect.anything(), { userId: "user-1" });
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        summary: "Roles changed: added Broker; removed Admin",
        before: { roles: ["admin", "captain"] },
        after: { roles: ["broker", "captain"] },
      })
    );
  });

  it("takes the broker row out of the pickers when the broker role is taken away", async () => {
    await recordRoleChange(ctx(admin), {
      userId: "user-1",
      before: ["broker", "captain"],
      after: ["captain"],
    });
    expect(mocks.retireBrokerForUser).toHaveBeenCalledWith(expect.anything(), { userId: "user-1" });
    expect(mocks.ensureBrokerForUser).not.toHaveBeenCalled();
  });

  it("logs nothing when the save changed nothing, but still makes sure of the broker row", async () => {
    const out = await recordRoleChange(ctx(admin), {
      userId: "user-1",
      before: ["broker"],
      after: ["broker"],
    });
    expect(out).toEqual({ changed: false });
    expect(mocks.logEvent).not.toHaveBeenCalled();
    expect(mocks.ensureBrokerForUser).toHaveBeenCalledTimes(1);
  });

  it("refuses anyone who can't set roles", async () => {
    await expect(
      recordRoleChange(ctx(broker), { userId: "user-1", before: [], after: ["admin"] })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });
});
