import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { DEFAULT_POLICY, type Policy } from "@/shared/domain/policy";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({ updatePolicyRow: vi.fn(), logEvent: vi.fn() }));
vi.mock("@/features/app-settings/queries/policy.writes", () => ({
  updatePolicyRow: mocks.updatePolicyRow,
}));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { updatePolicy } = await import("./update-policy");

const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(), after: () => {} });
const superAdmin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin", "superadmin"] };
const admin: Actor = { kind: "STAFF", userId: "admin-2", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };
const before: Policy = { ...DEFAULT_POLICY, updatedAt: new Date("2026-10-01T00:00:00Z") };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.updatePolicyRow.mockImplementation(async (_tx, patch: Partial<Policy>) => ({
    before,
    after: { ...before, ...patch, updatedAt: new Date("2026-10-22T00:00:00Z") },
  }));
});

describe("updatePolicy", () => {
  it("writes the patch as the super admin and logs settings.changed with before and after", async () => {
    const after = await updatePolicy(ctx(superAdmin), {
      serviceFeeBps: 450,
      depositBps: 3000,
      priceRoundingCents: 1000,
      mailingAddress: "  1 Ocean Dr, Miami FL  ",
    });
    expect(mocks.updatePolicyRow).toHaveBeenCalledWith(
      tx,
      {
        serviceFeeBps: 450,
        depositBps: 3000,
        priceRoundingCents: 1000,
        mailingAddress: "1 Ocean Dr, Miami FL",
      },
      "admin-1"
    );
    expect(after.serviceFeeBps).toBe(450);
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "admin-1",
      type: "settings.changed",
      summary:
        "Settings changed: Service fee 3.99% → 4.5%; Deposit 50% → 30%; Guest price rounding $5 → $10; Mailing address updated",
      before: {
        serviceFeeBps: 399,
        depositBps: 5000,
        priceRoundingCents: 500,
        mailingAddress: null,
      },
      after: {
        serviceFeeBps: 450,
        depositBps: 3000,
        priceRoundingCents: 1000,
        mailingAddress: "1 Ocean Dr, Miami FL",
      },
    });
  });

  it("logs nothing when nothing changes", async () => {
    await updatePolicy(ctx(superAdmin), { serviceFeeBps: 399 });
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("clears the mailing address with a blank", async () => {
    await updatePolicy(ctx(superAdmin), { mailingAddress: "   " });
    expect(mocks.updatePolicyRow).toHaveBeenCalledWith(tx, { mailingAddress: null }, "admin-1");
  });

  it("is for super admins only (settings:edit): an admin reads them", async () => {
    for (const actor of [broker, admin]) {
      await expect(updatePolicy(ctx(actor), { depositBps: 3000 })).rejects.toBeInstanceOf(
        AccessDenied
      );
    }
    expect(mocks.updatePolicyRow).not.toHaveBeenCalled();
  });

  it("needs a person: settings name who changed them", async () => {
    await expect(
      updatePolicy(ctx({ kind: "SYSTEM", reason: "script" }), { depositBps: 3000 })
    ).rejects.toBeInstanceOf(AccessDenied);
  });

  it("refuses numbers outside the table's ranges, naming each field", async () => {
    const error = await updatePolicy(ctx(superAdmin), {
      serviceFeeBps: 2001,
      quoteHoldHours: 0,
      balanceDueDays: 1.5,
      depositBps: 5000,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidFields);
    expect(Object.keys((error as InvalidFields).fieldErrors).sort()).toEqual([
      "balanceDueDays",
      "quoteHoldHours",
      "serviceFeeBps",
    ]);
    expect(mocks.updatePolicyRow).not.toHaveBeenCalled();
  });
});
