import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * deleteGuest's own check (staff roles spec, money 12), the second line
 * behind the door: a staff login whose roles lack customer:delete (no such
 * role yet, so it's withheld from an admin in requireActorCan) is refused
 * before the record is read; an admin gets through to its lock as today.
 * The database is never reached: the lock stands in for it.
 */

const mocks = vi.hoisted(() => ({
  withheld: {} as Record<string, string[]>,
  lockCustomer: vi.fn(),
  deleteCustomer: vi.fn(),
  releaseLogin: vi.fn(),
  logEvent: vi.fn(),
}));

/** Thrown by the record's lock: the permission checks let the delete through. */
class ReachedTheRecord extends Error {}

vi.mock("@/shared/lib/auth/actor", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/shared/lib/auth/actor")>();
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  return {
    ...real,
    requireActorCan: (...args: Parameters<typeof real.requireActorCan>) => {
      const [, asked, message] = args;
      const withheld = Object.entries(asked).some(([key, actions]) =>
        (actions as string[]).some((a) => mocks.withheld[key]?.includes(a))
      );
      if (withheld) throw new Denied(message, 403);
      real.requireActorCan(...args);
    },
  };
});
vi.mock("../queries/customers.writes", () => ({
  lockCustomer: mocks.lockCustomer,
  deleteCustomer: mocks.deleteCustomer,
}));
vi.mock("../queries/customers.reads", () => ({ guestHistory: vi.fn() }));
vi.mock("@/features/users/use-cases/delete-login", () => ({
  deletedBy: (actor: { userId: string }) => actor.userId,
  releaseLogin: mocks.releaseLogin,
}));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { deleteGuest } = await import("./delete-guest");

const tx = { name: "tx" } as unknown as Tx;
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(), after: () => {} });
const input = { customerId: "8c2d1e0f-3a4b-4c5d-8e6f-7a8b9c0d1e2f", userId: null };

async function outcome(work: Promise<unknown>): Promise<string> {
  const error = await work.then(
    () => null,
    (e: unknown) => e
  );
  if (error instanceof ReachedTheRecord) return "reached the record";
  if (error instanceof AccessDenied) return error.message;
  throw error;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.withheld = {};
  mocks.lockCustomer.mockRejectedValue(new ReachedTheRecord());
});

describe("deleteGuest", () => {
  it("refuses staff without customer:delete before the record is read", async () => {
    mocks.withheld = { customer: ["delete"] };
    expect(await outcome(deleteGuest(ctx(admin), input))).toBe("Only an admin can delete a guest.");
    expect(mocks.lockCustomer).not.toHaveBeenCalled();
    expect(mocks.deleteCustomer).not.toHaveBeenCalled();
    expect(mocks.releaseLogin).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("refuses a broker, who has no customer:view-all", async () => {
    expect(await outcome(deleteGuest(ctx(broker), input))).toBe("Only the KOS team can do that.");
    expect(mocks.lockCustomer).not.toHaveBeenCalled();
  });

  it("lets an admin through, as today", async () => {
    expect(await outcome(deleteGuest(ctx(admin), input))).toBe("reached the record");
  });
});
