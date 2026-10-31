import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";

/**
 * A staff edit to a login's email, phone or name (updateUserDetails, the
 * person page's rows): the real save (userService.updateDetails) against a
 * stand-in database, and the Activity line it leaves. A line only when the
 * saved value really changed, compared the way the save stores it, and none
 * when the save fails.
 */

interface Row {
  firstName: string | null;
  lastName: string | null;
  email: string;
  phoneNumber: string | null;
}

const mocks = vi.hoisted(() => ({
  user: null as SessionUser | null,
  current: null as Row | null,
  saved: [] as Record<string, unknown>[],
  saveError: null as unknown,
  logEvent: vi.fn(),
}));

vi.mock("@/database/client", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => (mocks.current ? [mocks.current] : []) }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          if (mocks.saveError) throw mocks.saveError;
          mocks.saved.push(values);
        },
      }),
    }),
    transaction: async (work: (tx: unknown) => Promise<unknown>) =>
      work({ execute: async () => undefined }),
  },
}));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));
vi.mock("@/shared/lib/auth/auth", () => ({ auth: {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/features/owner-accounts/owner-accounts.service", () => ({}));
vi.mock("@/features/users/user-access.service", () => ({}));
vi.mock("@/features/customers/use-cases", () => ({ linkCustomerToUser: {} }));
vi.mock("@/features/users/use-cases", () => ({ recordRoleChange: {} }));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async (request: Parameters<typeof rolesCan>[1]) => {
      if (!mocks.user) throw new AccessDenied("Sign in first.", 401);
      if (!rolesCan(mocks.user.roles, request)) throw new AccessDenied("Not allowed.");
      return mocks.user;
    },
  };
});

const { updateUserDetails } = await import("./user.data");

const MARIA = "5b0f3a2e-8f9c-4d1a-9a57-0c2d3e4f5a6b";

const admin: SessionUser = {
  id: "admin-1",
  email: "staff@kos.test",
  name: "Staff",
  firstName: null,
  lastName: null,
  profileImage: null,
  phoneNumber: null,
  phoneVerified: false,
  emailVerified: true,
  twoFactorEnabled: false,
  roles: ["admin"],
  isAdmin: true,
  isBroker: false,
  isOwner: false,
  isCaptain: false,
  isCrew: false,
};

/** The Activity lines written, by summary. */
const lines = () => mocks.logEvent.mock.calls.map(([, e]) => (e as { summary: string }).summary);

beforeEach(() => {
  mocks.logEvent.mockReset();
  mocks.user = admin;
  mocks.current = {
    firstName: "Maria",
    lastName: "Alvarez",
    email: "maria@old.com",
    phoneNumber: "+13055550142",
  };
  mocks.saved = [];
  mocks.saveError = null;
});

describe("updateUserDetails", () => {
  it("logs a new email on the person, as saved (lower-cased), with who changed it", async () => {
    await updateUserDetails(MARIA, { email: "Maria@New.com" });
    expect(mocks.saved[0]).toMatchObject({ email: "maria@new.com", emailVerified: false });
    expect(mocks.logEvent).toHaveBeenCalledTimes(1);
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ actor: { kind: "STAFF", userId: "admin-1", roles: ["admin"] } }),
      {
        subjectUserId: MARIA,
        type: "user.details_changed",
        summary: "Email changed from maria@old.com to maria@new.com (not confirmed yet)",
        before: { email: "maria@old.com" },
        after: { email: "maria@new.com" },
      }
    );
  });

  it.each([
    ["the same email in capitals", { email: "MARIA@old.com" }],
    ["the same phone as people write it", { phoneNumber: "(305) 555-0142" }],
    ["the same name", { firstName: "Maria", lastName: "Alvarez" }],
  ])("logs nothing for %s", async (_, input) => {
    await updateUserDetails(MARIA, input);
    expect(mocks.saved).toHaveLength(1);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("logs a phone added or taken away, as the person page shows it", async () => {
    mocks.current!.phoneNumber = null;
    await updateUserDetails(MARIA, { phoneNumber: "305-555-0199" });
    mocks.current!.phoneNumber = "+13055550199";
    await updateUserDetails(MARIA, { phoneNumber: null });
    expect(lines()).toEqual([
      "Phone changed from none to +1 (305) 555-0199",
      "Phone changed from +1 (305) 555-0199 to none",
    ]);
    expect(mocks.saved[0]).toMatchObject({ phoneNumber: "+13055550199", phoneVerified: false });
  });

  it("stores an old row's 10-digit number as +1…, still verified and with no line", async () => {
    mocks.current!.phoneNumber = "3055550142";
    await updateUserDetails(MARIA, { phoneNumber: "305-555-0142" });
    expect(mocks.saved[0]).toMatchObject({ phoneNumber: "+13055550142" });
    expect(mocks.saved[0]).not.toHaveProperty("phoneVerified");
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("logs a new name", async () => {
    await updateUserDetails(MARIA, { firstName: "Maria", lastName: "Alvarez-Ruiz" });
    expect(lines()).toEqual(["Name changed from Maria Alvarez to Maria Alvarez-Ruiz"]);
  });

  it("logs nothing when the save fails (another login has that email)", async () => {
    mocks.saveError = Object.assign(new Error("duplicate key"), { code: "23505" });
    const saving = updateUserDetails(MARIA, { email: "taken@new.com" });
    await expect(saving).rejects.toBeInstanceOf(UserFacingError);
    await expect(saving).rejects.toMatchObject({
      message: "Someone else already uses that email.",
    });
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("refuses a broker before saving anything", async () => {
    mocks.user = { ...admin, id: "broker-1", roles: ["broker"], isAdmin: false, isBroker: true };
    await expect(updateUserDetails(MARIA, { email: "b@new.com" })).rejects.toBeInstanceOf(
      AccessDenied
    );
    expect(mocks.saved).toHaveLength(0);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });
});
