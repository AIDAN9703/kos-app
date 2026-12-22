import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamLoginRow } from "@/features/team/queries/team.reads";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";

/**
 * Settings > Workspace members' doors and the Access row's Broker
 * (user.data.ts), with the login reads, the account service and the use
 * cases stood in for: only a super admin changes the team; a login is a
 * workspace member or a broker, never both from now on, but an older login that is both can
 * still be given a level (it replaces both) or have Broker turned off; you
 * can't take away your own super admin; an invite stands when its email
 * fails; and only an invite that is nothing but the invite is withdrawn.
 * Add person's createUser (captains and crew) never gives a role. Every
 * change is told to the super admins (alertAccessChange), even when its log
 * line fails; a refusal tells no one.
 * The database side (test/db/team.test.ts) runs the same doors for real.
 */

const ID = "5b0f3a2e-8f9c-4d1a-9a57-0c2d3e4f5a6b";
const NEW_ID = "6c1f4b3f-9a0d-4e2b-8b68-1d3e4f5a6b7c";

const mocks = vi.hoisted(() => ({
  user: null as SessionUser | null,
  /** The login the reads return, or null for none. */
  login: null as TeamLoginRow | null,
  /** findLoginByEmail's answer. */
  byEmail: null as { id: string } | null,
  setUpEmail: vi.fn(async (_id: string) => true as boolean),
  createUser: vi.fn(async (_input: unknown) => ({ id: "", email: "" })),
  setAssignableRoles: vi.fn(async (_id: string, _picked: string[]) => ({
    before: [] as string[],
    after: [] as string[],
  })),
  hasNoRecords: vi.fn(async (_id: string) => true as boolean),
  runUseCase: vi.fn(async (_useCase: { name: string }, _input: unknown) => undefined),
  alert: vi.fn(async (_change: unknown) => [] as string[]),
}));

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/commissions/queries/brokers.reads", () => ({
  findLoginByEmail: async () => mocks.byEmail,
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({}));
vi.mock("@/features/messaging/access-alerts", () => ({ alertAccessChange: mocks.alert }));
vi.mock("@/features/customers/use-cases", () => ({
  linkCustomerToUser: { name: "linkCustomerToUser" },
  deleteGuest: { name: "deleteGuest" },
}));
vi.mock("@/features/team/queries/team.reads", () => ({
  findTeamLogin: async () => mocks.login,
}));
vi.mock("@/features/users/use-cases", () => ({
  recordRoleChange: { name: "recordRoleChange" },
  deleteLogin: { name: "deleteLogin" },
}));
vi.mock("@/features/users/use-cases/record-deactivation", () => ({ recordDeactivation: {} }));
vi.mock("@/features/users/use-cases/record-login-details-change", () => ({
  recordLoginDetailsChange: {},
}));
vi.mock("@/features/users/user.service", () => ({
  userService: {
    loginGuardOf: async () =>
      mocks.login && {
        roles: mocks.login.roles,
        email: mocks.login.email,
        emailVerified: true,
        name: mocks.login.name,
        onOwnerTeam: false,
        deactivated: false,
      },
    createUser: mocks.createUser,
    setAssignableRoles: mocks.setAssignableRoles,
    sendSetUpEmail: mocks.setUpEmail,
    hasNoRecords: mocks.hasNoRecords,
  },
}));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: mocks.runUseCase }));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  type Request = Parameters<typeof rolesCan>[1];
  return {
    assertCan: async (request: Request) => {
      if (!mocks.user) throw new AccessDenied("Sign in first.", 401);
      if (!rolesCan(mocks.user.roles, request)) throw new AccessDenied("Not allowed.");
      return mocks.user;
    },
    can: (user: SessionUser, request: Request) => rolesCan(user.roles, request),
  };
});

const { createUser, inviteToTeam, setBrokerAccess, setTeamAccess, withdrawTeamInvite } =
  await import("./user.data");

const viewer = (id: string, roles: Role[]): SessionUser => ({
  id,
  email: `${id}@kos.test`,
  name: "Staff",
  firstName: null,
  lastName: null,
  profileImage: null,
  phoneNumber: null,
  phoneVerified: false,
  emailVerified: true,
  roles,
  isStaff: true,
  isAdmin: roles.includes("admin"),
  isSuperAdmin: roles.includes("superadmin"),
  isBroker: false,
  isOwner: false,
  isCaptain: false,
  isCrew: false,
});

const superAdmin = viewer("super-1", ["admin", "superadmin"]);

const loginOf = (roles: Role[], over: Partial<TeamLoginRow> = {}): TeamLoginRow => ({
  id: ID,
  firstName: "Sam",
  lastName: "Reed",
  name: "Sam Reed",
  email: "sam@example.com",
  phone: null,
  roles,
  deactivated: false,
  createdAt: new Date("2026-12-01"),
  hasGuestRecord: false,
  onOwnerTeam: false,
  providers: [],
  emailVerified: false,
  phoneVerified: false,
  firstSignedInAt: null,
  ...over,
});

const invite = {
  firstName: "Sam",
  lastName: "Reed",
  email: "Sam@Example.com",
  phoneNumber: null,
  access: "ops" as const,
};

/** The roles each setAssignableRoles call picked. */
const picked = () => mocks.setAssignableRoles.mock.calls.map(([, roles]) => roles);
/** The use cases run, by name. */
const ran = () => mocks.runUseCase.mock.calls.map(([useCase]) => useCase.name);
/** What each alert to the super admins said, without its time. */
const alerts = () =>
  mocks.alert.mock.calls.map(([change]) => {
    const { at, ...rest } = change as { at: Date };
    expect(at).toBeInstanceOf(Date);
    return rest;
  });
const byBoss = { name: "Staff", email: "super-1@kos.test" };
const sam = { id: ID, name: "Sam Reed", email: "sam@example.com" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user = superAdmin;
  mocks.login = null;
  mocks.byEmail = null;
  mocks.setUpEmail.mockResolvedValue(true);
  mocks.createUser.mockResolvedValue({ id: NEW_ID, email: "sam@example.com" });
  mocks.hasNoRecords.mockResolvedValue(true);
});

describe("only a super admin changes the team", () => {
  it("refuses an admin and Operations every team door, before anything is read or saved", async () => {
    for (const roles of [["admin"], ["ops"], ["finance"], ["marketing"]] as Role[][]) {
      mocks.user = viewer("staff-1", roles);
      await expect(inviteToTeam(invite), roles.join()).rejects.toBeInstanceOf(AccessDenied);
      await expect(setTeamAccess(ID, "ops"), roles.join()).rejects.toBeInstanceOf(AccessDenied);
      await expect(setBrokerAccess(ID, true), roles.join()).rejects.toBeInstanceOf(AccessDenied);
      await expect(withdrawTeamInvite(ID), roles.join()).rejects.toBeInstanceOf(AccessDenied);
    }
    mocks.user = viewer("admin-1", ["admin"]);
    await expect(setTeamAccess(ID, "ops")).rejects.toThrow(
      "Only a super admin can change someone's access."
    );
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.setAssignableRoles).not.toHaveBeenCalled();
    expect(mocks.runUseCase).not.toHaveBeenCalled();
    expect(mocks.alert).not.toHaveBeenCalled();
  });
});

describe("every change is told to the super admins", () => {
  it("an invite: who, as what, by whom", async () => {
    await inviteToTeam({ ...invite, access: "finance" });
    expect(alerts()).toEqual([
      {
        kind: "invited",
        person: { id: NEW_ID, name: "Sam Reed", email: "sam@example.com" },
        by: byBoss,
        before: [],
        after: ["finance"],
      },
    ]);
  });

  it("an existing login given a level, with its roles before and after", async () => {
    mocks.byEmail = { id: ID };
    mocks.login = loginOf(["customer"], { emailVerified: true });
    mocks.setAssignableRoles.mockResolvedValueOnce({ before: ["customer"], after: ["ops"] });
    await inviteToTeam({ ...invite, existing: true });
    expect(alerts()).toEqual([
      { kind: "access", person: sam, by: byBoss, before: ["customer"], after: ["ops"] },
    ]);
  });

  it("a level changed or taken away, and Broker on or off", async () => {
    mocks.login = loginOf(["admin"], { emailVerified: true });
    mocks.setAssignableRoles.mockResolvedValueOnce({ before: ["admin"], after: ["ops"] });
    await setTeamAccess(ID, "ops");
    mocks.login = loginOf(["customer"]);
    mocks.setAssignableRoles.mockResolvedValueOnce({ before: ["customer"], after: ["broker"] });
    await setBrokerAccess(ID, true);
    expect(alerts()).toEqual([
      { kind: "access", person: sam, by: byBoss, before: ["admin"], after: ["ops"] },
      { kind: "access", person: sam, by: byBoss, before: ["customer"], after: ["broker"] },
    ]);
  });

  it("is told even when the log line fails, and the failure still reaches the screen", async () => {
    mocks.login = loginOf(["admin"], { emailVerified: true });
    mocks.setAssignableRoles.mockResolvedValueOnce({ before: ["admin"], after: [] });
    mocks.runUseCase.mockRejectedValueOnce(new Error("log failed"));
    await expect(setTeamAccess(ID, null)).rejects.toThrow("log failed");
    expect(alerts()).toEqual([
      { kind: "access", person: sam, by: byBoss, before: ["admin"], after: [] },
    ]);
  });

  it("an invite withdrawn, once its login is deleted", async () => {
    mocks.login = loginOf(["ops"]);
    await withdrawTeamInvite(ID);
    expect(alerts()).toEqual([
      { kind: "invite_withdrawn", person: sam, by: byBoss, before: ["ops"], after: [] },
    ]);
  });

  it("nothing for a refusal", async () => {
    mocks.login = loginOf(["broker"]);
    await expect(setTeamAccess(ID, "ops")).rejects.toThrow("They're a broker.");
    mocks.login = loginOf(["ops", "captain"]);
    await expect(withdrawTeamInvite(ID)).rejects.toThrow("This invite can't be withdrawn");
    mocks.byEmail = { id: ID };
    mocks.login = loginOf(["customer"]);
    await expect(inviteToTeam(invite)).resolves.toMatchObject({ outcome: "exists" });
    expect(mocks.alert).not.toHaveBeenCalled();
  });
});

describe("inviteToTeam", () => {
  it("makes the login with the level's roles, logs it, then sends the set-up email", async () => {
    const result = await inviteToTeam({ ...invite, access: "superadmin" });
    expect(mocks.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: "sam@example.com", roles: ["admin", "superadmin"] })
    );
    expect(ran()).toEqual(["recordRoleChange", "linkCustomerToUser"]);
    expect(mocks.runUseCase.mock.calls[0][1]).toEqual({
      userId: NEW_ID,
      before: [],
      after: ["admin", "superadmin"],
    });
    expect(mocks.setUpEmail).toHaveBeenCalledWith(NEW_ID);
    expect(result).toEqual({
      outcome: "invited",
      userId: NEW_ID,
      email: "sent",
      accessIncomplete: false,
    });
  });

  it("keeps the invite when the email fails, and says so", async () => {
    mocks.setUpEmail.mockRejectedValueOnce(new Error("Email provider down"));
    const result = await inviteToTeam(invite);
    expect(mocks.createUser).toHaveBeenCalledTimes(1);
    expect(ran()).toContain("recordRoleChange");
    expect(result).toMatchObject({ outcome: "invited", userId: NEW_ID, email: "failed" });
  });

  it("asks first for an email that already has a login, and changes nothing", async () => {
    mocks.byEmail = { id: ID };
    mocks.login = loginOf(["customer"], { emailVerified: true });
    const result = await inviteToTeam(invite);
    expect(result).toEqual({ outcome: "exists", userId: ID, name: "Sam Reed", signedIn: true });
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.setAssignableRoles).not.toHaveBeenCalled();
    expect(mocks.setUpEmail).not.toHaveBeenCalled();
  });

  it("gives an existing login the level once asked, emailing only one that never signed in", async () => {
    mocks.byEmail = { id: ID };
    mocks.login = loginOf(["customer"], { emailVerified: true });
    const signedIn = await inviteToTeam({ ...invite, existing: true });
    expect(picked()).toEqual([["ops"]]);
    expect(ran()).toEqual(["recordRoleChange"]);
    expect(mocks.setUpEmail).not.toHaveBeenCalled();
    expect(signedIn).toEqual({ outcome: "granted", userId: ID, name: "Sam Reed", email: "none" });

    mocks.login = loginOf(["captain"]);
    const never = await inviteToTeam({ ...invite, existing: true });
    expect(mocks.setUpEmail).toHaveBeenCalledWith(ID);
    expect(never).toMatchObject({ outcome: "granted", email: "sent" });
  });

  it("refuses an email that is a broker's, already a workspace member's, or deactivated", async () => {
    mocks.byEmail = { id: ID };
    for (const [roles, deactivated, words] of [
      [["broker"], false, "They're a broker."],
      [["ops"], false, "They're already a workspace member."],
      [["admin", "broker"], false, "They're already a workspace member."],
      [["customer"], true, "That account is deactivated."],
    ] as [Role[], boolean, string][]) {
      mocks.login = loginOf(roles, { deactivated });
      await expect(inviteToTeam({ ...invite, existing: true }), roles.join()).rejects.toThrow(
        words
      );
    }
    expect(mocks.setAssignableRoles).not.toHaveBeenCalled();
  });

  it("refuses a level it doesn't know", async () => {
    await expect(
      inviteToTeam({ ...invite, access: "broker" as unknown as "ops" })
    ).rejects.toThrow();
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
});

describe("setTeamAccess", () => {
  it("changes a member's level and takes it away, keeping captain and crew", async () => {
    mocks.login = loginOf(["ops", "captain"], { emailVerified: true });
    mocks.setAssignableRoles.mockResolvedValueOnce({
      before: ["ops", "captain"],
      after: ["captain", "finance"],
    });
    await expect(setTeamAccess(ID, "finance")).resolves.toEqual({
      name: "Sam Reed",
      joined: false,
      left: false,
      brokerOff: false,
      email: "none",
    });
    await expect(setTeamAccess(ID, null)).resolves.toMatchObject({ left: true });
    // setAssignableRoles replaces only the assignable roles: captain stays.
    expect(picked()).toEqual([["finance"], []]);
    expect(mocks.setUpEmail).not.toHaveBeenCalled();
  });

  it("gives an older login that is staff and a broker a level, which replaces both", async () => {
    for (const roles of [
      ["admin", "broker"],
      ["admin", "broker", "superadmin"],
    ] as Role[][]) {
      mocks.login = loginOf(roles, { emailVerified: true });
      mocks.setAssignableRoles.mockResolvedValueOnce({ before: roles, after: ["admin"] });
      // brokerOff: the sheet's toast says "Broker is off."
      await expect(setTeamAccess(ID, "admin"), roles.join()).resolves.toMatchObject({
        joined: false,
        brokerOff: true,
      });
    }
    await expect(setTeamAccess(ID, null)).resolves.toMatchObject({ left: true });
    expect(picked()).toEqual([["admin"], ["admin"], []]);
  });

  it("refuses a level for a login that is only a broker, or deactivated, and None for one off the team", async () => {
    mocks.login = loginOf(["broker"]);
    await expect(setTeamAccess(ID, "ops")).rejects.toThrow("They're a broker.");
    mocks.login = loginOf(["customer"], { deactivated: true });
    await expect(setTeamAccess(ID, "ops")).rejects.toThrow("That account is deactivated.");
    mocks.login = loginOf(["customer"]);
    await expect(setTeamAccess(ID, null)).rejects.toThrow("They're not a workspace member.");
    expect(mocks.setAssignableRoles).not.toHaveBeenCalled();
  });

  it("emails a login given its first level that never signed in", async () => {
    mocks.login = loginOf(["captain"]);
    await expect(setTeamAccess(ID, "ops")).resolves.toMatchObject({ joined: true, email: "sent" });
    expect(mocks.setUpEmail).toHaveBeenCalledWith(ID);
  });

  it("never lets a super admin take away their own super admin", async () => {
    mocks.user = viewer(ID, ["admin", "superadmin"]);
    mocks.login = loginOf(["admin", "superadmin"], { emailVerified: true });
    for (const access of ["admin", "ops", null] as const) {
      await expect(setTeamAccess(ID, access), String(access)).rejects.toThrow(
        "You can't remove your own super admin access."
      );
    }
    expect(mocks.setAssignableRoles).not.toHaveBeenCalled();
  });
});

describe("setBrokerAccess", () => {
  it("turns Broker on for a guest, and off again", async () => {
    mocks.login = loginOf(["customer"]);
    await setBrokerAccess(ID, true);
    mocks.login = loginOf(["broker"]);
    await setBrokerAccess(ID, false);
    expect(picked()).toEqual([["broker"], []]);
    expect(ran()).toEqual(["recordRoleChange", "recordRoleChange"]);
  });

  it("refuses Broker on for a login on the team", async () => {
    for (const roles of [["ops"], ["admin", "superadmin"]] as Role[][]) {
      mocks.login = loginOf(roles);
      await expect(setBrokerAccess(ID, true), roles.join()).rejects.toThrow(
        "They're a workspace member."
      );
    }
    expect(mocks.setAssignableRoles).not.toHaveBeenCalled();
  });

  it("always turns Broker off, keeping an older login's team level", async () => {
    mocks.login = loginOf(["admin", "broker", "superadmin"]);
    await setBrokerAccess(ID, false);
    expect(picked()).toEqual([["admin", "superadmin"]]);
  });

  it("refuses Broker on for a deactivated login, and still turns it off", async () => {
    mocks.login = loginOf(["customer"], { deactivated: true });
    await expect(setBrokerAccess(ID, true)).rejects.toThrow("That account is deactivated.");
    expect(mocks.setAssignableRoles).not.toHaveBeenCalled();
    expect(mocks.runUseCase).not.toHaveBeenCalled();

    mocks.login = loginOf(["broker"], { deactivated: true });
    await setBrokerAccess(ID, false);
    expect(picked()).toEqual([[]]);
  });
});

describe("Add person > Captain or Crew (createUser)", () => {
  it("makes a login with no role, whatever is sent, and emails nothing yet", async () => {
    // Operations add captains and crew too; a role sent with it is dropped, never given.
    mocks.user = viewer("ops-1", ["ops"]);
    const sent = { ...invite, roles: ["admin", "superadmin"] };
    await expect(createUser(sent as Parameters<typeof createUser>[0])).resolves.toEqual({
      id: NEW_ID,
    });
    expect(mocks.createUser).toHaveBeenCalledWith({
      firstName: "Sam",
      lastName: "Reed",
      email: "Sam@Example.com",
      phoneNumber: null,
      roles: [],
    });
    expect(ran()).toEqual(["linkCustomerToUser"]);
    expect(mocks.setUpEmail).not.toHaveBeenCalled();
  });
});

describe("withdrawTeamInvite", () => {
  it("deletes a login that is nothing but the invite, checked again under the delete's lock", async () => {
    mocks.login = loginOf(["ops"]);
    await withdrawTeamInvite(ID);
    expect(ran()).toEqual(["deleteLogin"]);
    // deleteLogin reads the login again once it holds its lock (isBareInvite).
    expect(mocks.runUseCase.mock.calls[0][1]).toEqual({ userId: ID, bareInviteOnly: true });
  });

  it("refuses one with more: a captain given Operations, a guest record, history, a sign-in", async () => {
    for (const login of [
      loginOf(["ops", "captain"]),
      loginOf(["ops"], { hasGuestRecord: true }),
      loginOf(["ops"], { emailVerified: true }),
    ]) {
      mocks.login = login;
      await expect(withdrawTeamInvite(ID)).rejects.toThrow("This invite can't be withdrawn");
    }
    mocks.login = loginOf(["ops"]);
    mocks.hasNoRecords.mockResolvedValueOnce(false);
    await expect(withdrawTeamInvite(ID)).rejects.toThrow("This invite can't be withdrawn");
    expect(mocks.runUseCase).not.toHaveBeenCalled();
  });
});
