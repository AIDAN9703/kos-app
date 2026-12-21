import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * An owner's contact email and phone changed by the KOS team, on the owner's
 * timeline (staff roles spec, money 2): while nobody is in the Owner role the
 * contact gets the owner's pay, so where that mail goes is on record, and the
 * owner:members the door needed is checked again here.
 */

const mocks = vi.hoisted(() => ({
  logEvent: vi.fn(),
  /** Statements the actor is treated as not holding: a staff role without them (none yet). */
  withheld: {} as Record<string, string[]>,
}));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));
vi.mock("@/shared/lib/auth/actor", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/shared/lib/auth/actor")>();
  return {
    ...real,
    requireActorCan: (...args: Parameters<typeof real.requireActorCan>) => {
      const [, asked, message] = args;
      const withheld = Object.entries(asked).some(([key, actions]) =>
        (actions as string[]).some((a) => mocks.withheld[key]?.includes(a))
      );
      if (withheld) throw new AccessDenied(message, 403);
      real.requireActorCan(...args);
    },
  };
});

const { ownerContactChangeSummary, recordOwnerContactChange } = await import(
  "./record-contact-change"
);

const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(), after: () => {} });
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };
const OWNER_ID = "owner-account-1";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.withheld = {};
});

describe("ownerContactChangeSummary", () => {
  it("says what changed, from what to what", () => {
    expect(
      ownerContactChangeSummary({ field: "email", from: "sam@old.test", to: "sam@new.test" })
    ).toBe("Contact email changed from sam@old.test to sam@new.test");
    expect(ownerContactChangeSummary({ field: "phone", from: null, to: "+13055550172" })).toBe(
      "Contact phone added: +13055550172"
    );
    expect(ownerContactChangeSummary({ field: "email", from: "sam@old.test", to: null })).toBe(
      "Contact email removed (was sam@old.test)"
    );
  });
});

describe("recordOwnerContactChange", () => {
  it("logs each change on the owner, before and after, with who made it", async () => {
    const out = await recordOwnerContactChange(ctx(admin), {
      ownerAccountId: OWNER_ID,
      changes: [
        { field: "email", from: "sam@old.test", to: "sam@new.test" },
        { field: "phone", from: "+13055550172", to: null },
      ],
      needsMembers: true,
    });
    expect(out).toEqual({ logged: 2 });
    expect(mocks.logEvent).toHaveBeenNthCalledWith(1, expect.objectContaining({ actor: admin }), {
      ownerAccountId: OWNER_ID,
      type: "owner_account.contact_changed",
      summary: "Contact email changed from sam@old.test to sam@new.test",
      before: { contactEmail: "sam@old.test" },
      after: { contactEmail: "sam@new.test" },
    });
    expect(mocks.logEvent).toHaveBeenNthCalledWith(2, expect.anything(), {
      ownerAccountId: OWNER_ID,
      type: "owner_account.contact_changed",
      summary: "Contact phone removed (was +13055550172)",
      before: { contactPhone: "+13055550172" },
      after: { contactPhone: null },
    });
  });

  it("refuses staff without owner:members when the door needed it, and logs nothing", async () => {
    mocks.withheld = { owner: ["members"] };
    const change = { field: "email" as const, from: null, to: "ops@kos.test" };
    await expect(
      recordOwnerContactChange(ctx(admin), {
        ownerAccountId: OWNER_ID,
        changes: [change],
        needsMembers: true,
      })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.logEvent).not.toHaveBeenCalled();
    // A change the door let owner:edit make (someone is in the Owner role) is logged.
    await recordOwnerContactChange(ctx(admin), {
      ownerAccountId: OWNER_ID,
      changes: [change],
      needsMembers: false,
    });
    expect(mocks.logEvent).toHaveBeenCalledTimes(1);
  });

  it("refuses anyone without owner:edit", async () => {
    await expect(
      recordOwnerContactChange(ctx(broker), {
        ownerAccountId: OWNER_ID,
        changes: [{ field: "phone", from: null, to: "+13055550172" }],
        needsMembers: false,
      })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });
});
