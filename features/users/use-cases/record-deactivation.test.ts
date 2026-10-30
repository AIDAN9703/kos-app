import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({ logEvent: vi.fn() }));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { recordDeactivation } = await import("./record-deactivation");

const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(), after: () => {} });
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("recordDeactivation", () => {
  it("logs who deactivated the login, on the person", async () => {
    const out = await recordDeactivation(ctx(admin), {
      userId: "user-1",
      wasDeactivated: false,
      deactivated: true,
    });
    expect(out).toEqual({ changed: true });
    // logEvent takes the actor from ctx: the admin who did it.
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.objectContaining({ actor: admin }), {
      subjectUserId: "user-1",
      type: "user.deactivated",
      summary: "Deactivated: signed out everywhere and can't sign in",
      before: { deactivated: false },
      after: { deactivated: true },
    });
  });

  it("logs a reactivation", async () => {
    await recordDeactivation(ctx(admin), {
      userId: "user-1",
      wasDeactivated: true,
      deactivated: false,
    });
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "user.reactivated",
        summary: "Reactivated: can sign in again",
        before: { deactivated: true },
        after: { deactivated: false },
      })
    );
  });

  it("logs nothing when the save changed nothing", async () => {
    const out = await recordDeactivation(ctx(admin), {
      userId: "user-1",
      wasDeactivated: true,
      deactivated: true,
    });
    expect(out).toEqual({ changed: false });
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("refuses anyone who can't deactivate", async () => {
    await expect(
      recordDeactivation(ctx(broker), {
        userId: "user-1",
        wasDeactivated: false,
        deactivated: true,
      })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });
});
