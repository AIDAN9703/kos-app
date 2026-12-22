import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import { EVENT_TYPES } from "@/shared/domain/event-types";

/**
 * A staff edit to a login's email, phone or name (updateUserDetails, the
 * person page's rows): the real save (userService.updateDetails) against a
 * stand-in database, and the Activity line it leaves. A line only when the
 * saved value really changed, compared the way the save stores it, and none
 * when the save fails. A new sign-in email needs user:set-email too. And
 * the team's logins: only a super admin gives access or changes someone
 * else's staff or broker login; the login of
 * someone on an owner's team needs owner:members (admins hold it). Never
 * your own sign-in email (Account settings changes it, with a code). A new
 * sign-in email is handed to the super admins' alert (alertAccessChange,
 * which decides who hears).
 */

interface Row {
  name: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phoneNumber: string | null;
  role?: string;
  /** On an owner's team (loginGuardOf's onOwnerTeam). */
  onOwnerTeam?: boolean;
  /** Its email was confirmed (loginGuardOf's emailVerified). */
  emailVerified?: boolean;
  /** Deactivated (loginGuardOf's deactivated). */
  banned?: boolean;
}

const mocks = vi.hoisted(() => ({
  user: null as SessionUser | null,
  /** Statements the signed-in user is treated as not holding: a staff role without them. */
  withheld: {} as Record<string, string[]>,
  current: null as Row | null,
  saved: [] as Record<string, unknown>[],
  saveError: null as unknown,
  logEvent: vi.fn(),
  alert: vi.fn(),
  banUser: vi.fn(),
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
vi.mock("@/features/messaging/access-alerts", () => ({ alertAccessChange: mocks.alert }));
vi.mock("@/shared/lib/auth/auth", () => ({
  auth: { api: { banUser: (...args: unknown[]) => mocks.banUser(...args) } },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/features/owner-accounts/owner-accounts.service", () => ({}));
vi.mock("@/features/users/user-access.service", () => ({}));
vi.mock("@/features/customers/use-cases", () => ({ linkCustomerToUser: {}, deleteGuest: {} }));
vi.mock("@/features/users/use-cases", () => ({ recordRoleChange: {}, deleteLogin: {} }));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  type Request = Parameters<typeof rolesCan>[1];
  const allowed = (user: SessionUser, request: Request) =>
    rolesCan(user.roles, request) &&
    !Object.entries(request).some(([key, actions]) =>
      (actions as string[]).some((a) => mocks.withheld[key]?.includes(a))
    );
  return {
    assertCan: async (request: Request) => {
      if (!mocks.user) throw new AccessDenied("Sign in first.", 401);
      if (!allowed(mocks.user, request)) throw new AccessDenied("Not allowed.");
      return mocks.user;
    },
    can: (user: SessionUser, request: Request) => allowed(user, request),
  };
});

const {
  deleteUser,
  OWN_EMAIL_REFUSAL,
  sendUserPasswordEmail,
  setBrokerAccess,
  setTeamAccess,
  setUserDeactivated,
  updateUserDetails,
} = await import("./user.data");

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
  roles: ["admin"],
  isStaff: true,
  isAdmin: true,
  isSuperAdmin: false,
  isBroker: false,
  isOwner: false,
  isCaptain: false,
  isCrew: false,
};

const superAdmin: SessionUser = {
  ...admin,
  id: "super-1",
  roles: ["admin", "superadmin"],
  isSuperAdmin: true,
};

/** The Activity lines written, by summary. */
const lines = () => mocks.logEvent.mock.calls.map(([, e]) => (e as { summary: string }).summary);

beforeEach(() => {
  mocks.logEvent.mockReset();
  mocks.alert.mockReset();
  mocks.user = admin;
  mocks.withheld = {};
  mocks.current = {
    name: "Maria Alvarez",
    firstName: "Maria",
    lastName: "Alvarez",
    email: "maria@old.com",
    phoneNumber: "+13055550142",
    emailVerified: true,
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

  it("needs set-email for a new sign-in email, not for the same one or a phone or name", async () => {
    // Staff with user:update but not user:set-email (a role without it).
    mocks.withheld = { user: ["set-email"] };
    await expect(updateUserDetails(MARIA, { email: "me@takeover.com" })).rejects.toThrow(
      "Only an admin can change the email someone signs in with."
    );
    expect(mocks.saved).toHaveLength(0);
    await updateUserDetails(MARIA, { email: "MARIA@old.com", phoneNumber: "305-555-0199" });
    await updateUserDetails(MARIA, { firstName: "Maria", lastName: "Alvarez-Ruiz" });
    expect(mocks.saved).toHaveLength(2);
    expect(mocks.saved[0]).not.toHaveProperty("email");
  });

  it("refuses your own sign-in email, pointing to Account settings, and keeps your name and phone", async () => {
    for (const me of [admin, superAdmin]) {
      mocks.user = { ...me, id: MARIA };
      await expect(updateUserDetails(MARIA, { email: "me@new.com" })).rejects.toThrow(
        OWN_EMAIL_REFUSAL
      );
      // An id in capitals (the app never sends one) is refused before anything is read.
      await expect(updateUserDetails(MARIA.toUpperCase(), { email: "me@new.com" })).rejects.toThrow(
        "User not found"
      );
    }
    expect(OWN_EMAIL_REFUSAL).toBe(
      "Change your own email in Account settings, where it's confirmed with a code."
    );
    expect(mocks.saved).toHaveLength(0);
    // The same address in capitals isn't a change; a phone or a name is yours to change here.
    await updateUserDetails(MARIA, { email: "MARIA@old.com", phoneNumber: "305-555-0199" });
    await updateUserDetails(MARIA, { firstName: "Maria", lastName: "Alvarez-Ruiz" });
    expect(mocks.saved).toHaveLength(2);
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it("hands a new sign-in email to the super admins' alert, with the old address", async () => {
    mocks.user = superAdmin;
    mocks.current!.role = "admin";
    await updateUserDetails(MARIA, { email: "Maria@New.com" });
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(mocks.alert).toHaveBeenCalledWith({
      kind: "email",
      person: { id: MARIA, name: "Maria Alvarez", email: "maria@old.com" },
      by: { name: "Staff", email: "staff@kos.test" },
      before: ["admin"],
      after: ["admin"],
      newEmail: "maria@new.com",
      oldEmailConfirmed: true,
      at: expect.any(Date),
    });
    // A phone or a name isn't access: nothing for the super admins.
    mocks.alert.mockReset();
    await updateUserDetails(MARIA, { phoneNumber: "305-555-0199" });
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it("refuses a broker before saving anything", async () => {
    mocks.user = {
      ...admin,
      id: "broker-1",
      roles: ["broker"],
      isStaff: false,
      isAdmin: false,
      isBroker: true,
    };
    await expect(updateUserDetails(MARIA, { email: "b@new.com" })).rejects.toBeInstanceOf(
      AccessDenied
    );
    expect(mocks.saved).toHaveLength(0);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });
});

describe("the team's logins", () => {
  const refusal = "Only a super admin can change a staff or broker login.";

  it("refuses an admin someone else's staff or broker login: email, password email, deactivate, delete", async () => {
    for (const role of ["admin,superadmin", "broker"]) {
      mocks.current!.role = role;
      await expect(updateUserDetails(MARIA, { email: "me@takeover.com" })).rejects.toThrow(refusal);
      await expect(sendUserPasswordEmail(MARIA)).rejects.toThrow(refusal);
      await expect(setUserDeactivated(MARIA, true)).rejects.toThrow(refusal);
      await expect(deleteUser(MARIA)).rejects.toThrow(refusal);
    }
    expect(mocks.saved).toHaveLength(0);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("lets a super admin change one, and an admin their own", async () => {
    mocks.current!.role = "admin,superadmin";
    mocks.user = superAdmin;
    await updateUserDetails(MARIA, { phoneNumber: "305-555-0199" });
    mocks.user = { ...admin, id: MARIA };
    mocks.current!.role = "admin";
    await updateUserDetails(MARIA, { phoneNumber: "305-555-0177" });
    expect(mocks.saved).toHaveLength(2);
  });

  it("leaves an admin changing guests, captains and crew", async () => {
    mocks.current!.role = "captain,crew";
    await updateUserDetails(MARIA, { email: "maria@new.com" });
    expect(mocks.saved).toHaveLength(1);
  });

  it("leaves an admin the login of someone on an owner's team, as today", async () => {
    mocks.current!.onOwnerTeam = true;
    await updateUserDetails(MARIA, { phoneNumber: "305-555-0199" });
    await updateUserDetails(MARIA, { email: "maria@new.com" });
    expect(mocks.saved).toHaveLength(2);
  });

  it("refuses it to staff without owner:members: email, phone, password email, deactivate", async () => {
    const owners = "Only an admin can change the login of someone on an owner's team.";
    mocks.current!.onOwnerTeam = true;
    mocks.withheld = { owner: ["members"] };
    await expect(updateUserDetails(MARIA, { email: "me@takeover.com" })).rejects.toThrow(owners);
    await expect(updateUserDetails(MARIA, { phoneNumber: "305-555-0199" })).rejects.toThrow(owners);
    await expect(sendUserPasswordEmail(MARIA)).rejects.toThrow(owners);
    await expect(setUserDeactivated(MARIA, true)).rejects.toThrow(owners);
    expect(mocks.saved).toHaveLength(0);
    expect(mocks.logEvent).not.toHaveBeenCalled();
    // Off an owner's team, the same staff change a guest's phone.
    mocks.current!.onOwnerTeam = false;
    await updateUserDetails(MARIA, { phoneNumber: "305-555-0199" });
    expect(mocks.saved).toHaveLength(1);
  });

  it("refuses an admin giving anyone access", async () => {
    // Settings > Workspace members' level and the Access row's Broker (team-doors.test.ts has
    // the rest, and that Add person's createUser never gives a role).
    await expect(setTeamAccess(MARIA, "ops")).rejects.toThrow(
      "Only a super admin can change someone's access."
    );
    await expect(setBrokerAccess(MARIA, true)).rejects.toThrow(
      "Only a super admin can change someone's access."
    );
  });

  it("never deletes your own login, and a broker deletes no one", async () => {
    mocks.user = { ...superAdmin, id: MARIA };
    mocks.current!.role = "admin,superadmin";
    await expect(deleteUser(MARIA)).rejects.toThrow("You can't delete your own account here.");
    mocks.user = {
      ...admin,
      id: "broker-1",
      roles: ["broker"],
      isStaff: false,
      isAdmin: false,
      isBroker: true,
    };
    mocks.current!.role = "customer";
    await expect(deleteUser(MARIA)).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("never lets a super admin take away their own super admin, so one is always left", async () => {
    mocks.user = { ...superAdmin, id: MARIA };
    await expect(setTeamAccess(MARIA, "admin")).rejects.toThrow(
      "You can't remove your own super admin access."
    );
    await expect(setUserDeactivated(MARIA, true)).rejects.toThrow(
      "You can't deactivate your own account."
    );
    // An id in capitals (the app never sends one) is refused before anything is read.
    await expect(setUserDeactivated(MARIA.toUpperCase(), true)).rejects.toThrow("User not found");
  });

  it("tells the super admins about a deactivation that was saved before a later step failed", async () => {
    mocks.user = superAdmin;
    mocks.current!.role = "ops";
    // Better Auth saves the ban; the clean-up after it fails (this fake database can't delete).
    mocks.banUser.mockImplementationOnce(async () => {
      mocks.current!.banned = true;
    });
    await expect(setUserDeactivated(MARIA, true)).rejects.toThrow();
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(mocks.alert).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "deactivated", before: ["ops"], after: ["ops"] })
    );
    // Their history says so too: trying again wouldn't be a change, so it's now or never.
    expect(mocks.logEvent).toHaveBeenCalledTimes(1);
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: EVENT_TYPES.USER_DEACTIVATED })
    );
  });

  it("tells no one when the ban itself failed", async () => {
    mocks.user = superAdmin;
    mocks.current!.role = "ops";
    mocks.banUser.mockRejectedValueOnce(new Error("down"));
    await expect(setUserDeactivated(MARIA, true)).rejects.toThrow("down");
    expect(mocks.alert).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });
});
