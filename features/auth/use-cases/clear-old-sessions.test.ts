import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { cronActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const m = vi.hoisted(() => ({ deleteSessionsExpiredBefore: vi.fn() }));
vi.mock("../queries/sessions.writes", () => ({
  deleteSessionsExpiredBefore: m.deleteSessionsExpiredBefore,
}));

const { clearOldSessions, OLD_SESSION_BATCH, OLD_SESSION_DAYS, oldSessionCutoff } = await import(
  "./clear-old-sessions"
);

const NOW = new Date("2026-10-30T13:00:00Z");
const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: NOW, after: () => {} });

beforeEach(() => {
  vi.resetAllMocks();
});

describe("clearOldSessions", () => {
  it("cuts off at 30 days before now", () => {
    expect(OLD_SESSION_DAYS).toBe(30);
    expect(oldSessionCutoff(NOW).toISOString()).toBe("2026-09-30T13:00:00.000Z");
  });

  it("deletes one bounded batch of sessions that expired before the cutoff, and counts it", async () => {
    m.deleteSessionsExpiredBefore.mockResolvedValue(3);
    expect(await clearOldSessions(ctx(cronActor("clear-old-sessions")), {})).toEqual({
      cleared: 3,
    });
    expect(m.deleteSessionsExpiredBefore).toHaveBeenCalledOnce();
    expect(m.deleteSessionsExpiredBefore).toHaveBeenCalledWith(
      tx,
      new Date("2026-09-30T13:00:00.000Z"),
      OLD_SESSION_BATCH
    );
    expect(OLD_SESSION_BATCH).toBe(1000);
  });

  it("is the scheduled job's alone", async () => {
    const staff: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
    await expect(clearOldSessions(ctx(staff), {})).rejects.toBeInstanceOf(AccessDenied);
    expect(m.deleteSessionsExpiredBefore).not.toHaveBeenCalled();
  });
});
