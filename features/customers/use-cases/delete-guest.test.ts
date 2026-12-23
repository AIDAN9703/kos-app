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
 * The database is never reached: the lock stands in for it. And what it does
 * about the mailing list: their Resend contact goes once the delete is saved.
 */

const mocks = vi.hoisted(() => ({
  withheld: {} as Record<string, string[]>,
  lockCustomer: vi.fn(),
  deleteCustomer: vi.fn(),
  releaseLogin: vi.fn(),
  logEvent: vi.fn(),
  guestHistory: vi.fn(),
  forgetInResend: vi.fn(),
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
vi.mock("../queries/customers.reads", () => ({ guestHistory: mocks.guestHistory }));
vi.mock("./forget-in-resend.flow", () => ({ forgetInResendFlow: mocks.forgetInResend }));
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

describe("deleteGuest and the mailing list", () => {
  const clear = {
    tripsOrLeads: false,
    messages: false,
    optedOut: false,
    agreedToTexts: false,
    ownerTeam: false,
    clientOf: null,
  };
  const guest = {
    id: input.customerId,
    userId: null,
    name: "Robin",
    email: "robin@example.com",
    resendContactId: "rc_1" as string | null,
  };
  /** Deletes them, and gives back what runs once the delete is saved. */
  async function remove(over: Partial<typeof guest> = {}, history: object = clear) {
    mocks.lockCustomer.mockResolvedValue({ ...guest, ...over });
    mocks.guestHistory.mockResolvedValue(history);
    const effects: (() => Promise<unknown> | unknown)[] = [];
    await deleteGuest({ ...ctx(admin), after: (effect) => void effects.push(effect) }, input);
    return effects;
  }

  it("takes their contact out of Resend, but only once the delete is saved", async () => {
    const effects = await remove();
    expect(mocks.deleteCustomer).toHaveBeenCalledWith(tx, guest.id);
    expect(mocks.forgetInResend).not.toHaveBeenCalled();
    for (const effect of effects) await effect();
    expect(mocks.forgetInResend.mock.calls).toEqual([
      [{ resendContactId: "rc_1", email: "robin@example.com" }],
    ]);
  });

  it("has nothing to take out for someone who never reached Resend", async () => {
    expect(await remove({ resendContactId: null })).toEqual([]);
    expect(mocks.deleteCustomer).toHaveBeenCalled();
  });

  it("keeps someone who unsubscribed, in KOS and in Resend", async () => {
    await expect(remove({}, { ...clear, optedOut: true })).rejects.toThrow(
      "They asked not to be emailed or texted, so their record stays."
    );
    expect(mocks.deleteCustomer).not.toHaveBeenCalled();
    expect(mocks.forgetInResend).not.toHaveBeenCalled();
  });
});
