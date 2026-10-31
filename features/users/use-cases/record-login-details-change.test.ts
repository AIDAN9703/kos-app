import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({ logEvent: vi.fn() }));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { loginDetailsSummary, recordLoginDetailsChange } = await import(
  "./record-login-details-change"
);

const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(), after: () => {} });
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("recordLoginDetailsChange", () => {
  it("logs a staff email change on the person, with who did it", async () => {
    const out = await recordLoginDetailsChange(ctx(admin), {
      userId: "user-1",
      changes: [{ field: "email", was: "maria@old.com", now: "maria@new.com" }],
    });
    expect(out).toEqual({ changed: true });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.objectContaining({ actor: admin }), {
      subjectUserId: "user-1",
      type: "user.details_changed",
      summary: "Email changed from maria@old.com to maria@new.com (not confirmed yet)",
      before: { email: "maria@old.com" },
      after: { email: "maria@new.com" },
    });
  });

  it("says every changed detail once, phones as people write them", () => {
    expect(
      loginDetailsSummary([
        { field: "name", was: "Maria A", now: "Maria Alvarez" },
        { field: "phone", was: null, now: "+13055550142" },
      ])
    ).toBe(
      "Name changed from Maria A to Maria Alvarez; Phone changed from none to +1 (305) 555-0142"
    );
  });

  it("reads a stand-in login address as none, as the person page does", () => {
    expect(
      loginDetailsSummary([
        { field: "email", was: "leo.captain@kos.placeholder", now: "leo@sea.com" },
      ])
    ).toBe("Email changed from none to leo@sea.com (not confirmed yet)");
  });

  it("logs nothing when the save changed nothing", async () => {
    const out = await recordLoginDetailsChange(ctx(admin), { userId: "user-1", changes: [] });
    expect(out).toEqual({ changed: false });
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("refuses an actor who can't update logins", async () => {
    await expect(
      recordLoginDetailsChange(ctx(broker), {
        userId: "user-1",
        changes: [{ field: "email", was: "a@x.com", now: "b@x.com" }],
      })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });
});
