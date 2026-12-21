import { beforeEach, describe, expect, it, vi } from "vitest";
import { holdsAdminPortal, type Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, InvalidFields, UserFacingError } from "@/shared/lib/errors";

/**
 * The Captain details door (updateCaptainDetails): admins only, a real user
 * id, and nothing reaches the profile that the schema didn't pass; the
 * usual trip pay needs trip:edit and trip:view-economics too. Make a
 * captain stays an admin's, not only a super admin's, and Operations' too
 * (CREW_JOBS: promoteToCaptain), on a login that isn't their own, a staff
 * or broker one, or on an owner's team; it asks for notes only. Stop being a
 * captain or crew (endJob): the same team's, the trips first, then the role,
 * then the log.
 */

const mocks = vi.hoisted(() => ({
  user: null as SessionUser | null,
  /** Statements taken from the signed-in user's roles, to stand for a role without them. */
  withheld: {} as Record<string, string[]>,
  updateDetails: vi.fn(),
  promoteFromAdmin: vi.fn(),
  crewPromoteFromAdmin: vi.fn(),
  runUseCase: vi.fn(),
  removeUserRole: vi.fn(),
  loginGuardOf: vi.fn(),
  calls: [] as string[],
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/features/profiles/captain-profile.service", () => ({
  captainProfileService: {
    updateDetails: mocks.updateDetails,
    promoteFromAdmin: mocks.promoteFromAdmin,
  },
}));
vi.mock("@/features/profiles/crew-profile.service", () => ({
  crewProfileService: { promoteFromAdmin: mocks.crewPromoteFromAdmin },
}));
vi.mock("@/features/trips/use-cases", () => ({ takeOffUpcoming: { name: "takeOffUpcoming" } }));
vi.mock("@/features/users/use-cases", () => ({ recordRoleChange: { name: "recordRoleChange" } }));
vi.mock("@/features/users/user-access.service", () => ({ removeUserRole: mocks.removeUserRole }));
vi.mock("@/features/users/user.service", () => ({
  userService: { loginGuardOf: mocks.loginGuardOf },
}));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: mocks.runUseCase }));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  type Request = Parameters<typeof rolesCan>[1];
  const allowed = (user: SessionUser, request: Request) =>
    rolesCan(user.roles, request) &&
    !Object.entries(request).some(([resource, actions]) =>
      (actions as string[]).some((a) => mocks.withheld[resource]?.includes(a))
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

const { endJob, promoteToCaptain, promoteToCrew, updateCaptainDetails } = await import(
  "./profiles.data"
);

const CAPTAIN = "5b0f3a2e-8f9c-4d1a-9a57-0c2d3e4f5a6b";

function person(roles: Role[]): SessionUser {
  return {
    id: `u-${roles.join("-")}`,
    email: "staff@kos.test",
    name: "Staff",
    firstName: null,
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles,
    isStaff: holdsAdminPortal(roles),
    isAdmin: roles.includes("admin"),
    isSuperAdmin: roles.includes("superadmin"),
    isBroker: roles.includes("broker"),
    isOwner: false,
    isCaptain: roles.includes("captain"),
    isCrew: false,
  };
}

beforeEach(() => {
  mocks.user = person(["admin"]);
  mocks.withheld = {};
  mocks.updateDetails.mockReset();
  mocks.promoteFromAdmin.mockReset();
  mocks.crewPromoteFromAdmin.mockReset();
  mocks.runUseCase.mockReset();
  mocks.removeUserRole.mockReset();
  // The login being changed: a guest's, unless a test says otherwise.
  mocks.loginGuardOf
    .mockReset()
    .mockResolvedValue({ roles: ["customer"], email: "sam@example.com", onOwnerTeam: false });
  mocks.calls = [];
});

describe("promoteToCaptain", () => {
  it("lets an admin who isn't a super admin make someone a captain, and logs it", async () => {
    mocks.promoteFromAdmin.mockResolvedValue({ before: ["customer"], after: ["captain"] });
    await promoteToCaptain(CAPTAIN, {});
    expect(mocks.promoteFromAdmin).toHaveBeenCalledWith(CAPTAIN, {}, mocks.user!.id);
    expect(mocks.runUseCase).toHaveBeenCalledWith(
      { name: "recordRoleChange" },
      { userId: CAPTAIN, before: ["customer"], after: ["captain"] },
      expect.objectContaining({ kind: "STAFF", roles: ["admin"] })
    );
  });

  it("takes notes only: license fields an old caller sends never reach the profile", async () => {
    mocks.promoteFromAdmin.mockResolvedValue({ before: ["customer"], after: ["captain"] });
    await promoteToCaptain(CAPTAIN, {
      adminNotes: "  Knows the Keys ",
      uscgLicensed: true,
      licenseExpiry: "2027-03-31",
      licenseType: "OUPV",
    });
    expect(mocks.promoteFromAdmin).toHaveBeenCalledWith(
      CAPTAIN,
      { adminNotes: "Knows the Keys" },
      mocks.user!.id
    );
  });

  it("names a field that's wrong, and saves nothing", async () => {
    const error = await promoteToCaptain(CAPTAIN, { adminNotes: "x".repeat(2001) }).catch(
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(InvalidFields);
    expect((error as InvalidFields).fieldErrors.adminNotes?.[0]).toMatch(/too long/);
    expect(mocks.promoteFromAdmin).not.toHaveBeenCalled();
  });

  it("is a 404 for someone who isn't there, with nothing logged", async () => {
    mocks.promoteFromAdmin.mockResolvedValue(null);
    await expect(promoteToCaptain(CAPTAIN, {})).rejects.toMatchObject({ status: 404 });
    expect(mocks.runUseCase).not.toHaveBeenCalled();
  });

  it("isn't a broker's", async () => {
    mocks.user = person(["broker"]);
    await expect(promoteToCaptain(CAPTAIN, {})).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.promoteFromAdmin).not.toHaveBeenCalled();
  });

  it("is Operations' too (CREW_JOBS, no set-role), never Finance's or Marketing's", async () => {
    mocks.promoteFromAdmin.mockResolvedValue({ before: ["customer"], after: ["captain"] });
    mocks.user = person(["ops"]);
    await promoteToCaptain(CAPTAIN, {});
    expect(mocks.runUseCase).toHaveBeenCalledWith(
      { name: "recordRoleChange" },
      { userId: CAPTAIN, before: ["customer"], after: ["captain"] },
      expect.objectContaining({ kind: "STAFF", roles: ["ops"] })
    );
    mocks.promoteFromAdmin.mockClear();
    for (const roles of [["finance"], ["marketing"]] as Role[][]) {
      mocks.user = person(roles);
      await expect(promoteToCaptain(CAPTAIN, {})).rejects.toBeInstanceOf(AccessDenied);
      await expect(promoteToCrew(CAPTAIN, {})).rejects.toBeInstanceOf(AccessDenied);
    }
    expect(mocks.promoteFromAdmin).not.toHaveBeenCalled();
    expect(mocks.crewPromoteFromAdmin).not.toHaveBeenCalled();
  });
});

describe("whose login Operations may give or take a job on", () => {
  const login = (roles: Role[], onOwnerTeam = false) =>
    mocks.loginGuardOf.mockResolvedValue({ roles, email: "x@example.com", onOwnerTeam });
  const staffLogins: Role[][] = [
    ["admin", "superadmin"],
    ["admin"],
    ["ops"],
    ["finance"],
    ["broker"],
  ];

  it("refuses Operations on a staff or broker login, one on an owner's team, and their own, writing nothing", async () => {
    mocks.promoteFromAdmin.mockResolvedValue({ before: ["customer"], after: ["captain"] });
    mocks.crewPromoteFromAdmin.mockResolvedValue({ before: ["customer"], after: ["crew"] });
    mocks.user = person(["ops"]);
    for (const roles of staffLogins) {
      login(roles);
      await expect(promoteToCaptain(CAPTAIN, {}), roles.join()).rejects.toThrow(
        "Only an admin can make this person a captain or crew"
      );
      await expect(promoteToCrew(CAPTAIN, {}), roles.join()).rejects.toBeInstanceOf(AccessDenied);
      await expect(endJob({ userId: CAPTAIN, job: "captain" })).rejects.toBeInstanceOf(
        AccessDenied
      );
    }
    login(["captain"], true);
    await expect(promoteToCrew(CAPTAIN, {})).rejects.toBeInstanceOf(AccessDenied);
    await expect(endJob({ userId: CAPTAIN, job: "captain" })).rejects.toBeInstanceOf(AccessDenied);
    // Their own login, whatever it holds.
    login(["ops"]);
    mocks.user = { ...person(["ops"]), id: CAPTAIN };
    await expect(promoteToCaptain(CAPTAIN, {})).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.promoteFromAdmin).not.toHaveBeenCalled();
    expect(mocks.crewPromoteFromAdmin).not.toHaveBeenCalled();
    expect(mocks.removeUserRole).not.toHaveBeenCalled();
    expect(mocks.runUseCase).not.toHaveBeenCalled();
  });

  it("lets Operations on a guest's, captain's or crew member's own login", async () => {
    mocks.promoteFromAdmin.mockResolvedValue({ before: ["crew"], after: ["crew", "captain"] });
    mocks.user = person(["ops"]);
    login(["crew"]);
    await promoteToCaptain(CAPTAIN, {});
    expect(mocks.promoteFromAdmin).toHaveBeenCalledTimes(1);
  });

  it("leaves admins and super admins as they were: any login, their own and a founder's too", async () => {
    mocks.promoteFromAdmin.mockResolvedValue({ before: ["admin"], after: ["admin", "captain"] });
    for (const me of [["admin"], ["admin", "superadmin"]] as Role[][]) {
      mocks.user = person(me);
      for (const roles of staffLogins) {
        login(roles, true);
        await expect(promoteToCaptain(CAPTAIN, {}), `${me} on ${roles}`).resolves.toBeNull();
      }
      mocks.user = { ...person(me), id: CAPTAIN };
      await expect(promoteToCaptain(CAPTAIN, {})).resolves.toBeNull();
    }
  });

  it("is a 404 for a login that isn't there, before anything is written", async () => {
    mocks.loginGuardOf.mockResolvedValue(null);
    await expect(promoteToCaptain(CAPTAIN, {})).rejects.toMatchObject({ status: 404 });
    await expect(endJob({ userId: CAPTAIN, job: "crew" })).rejects.toMatchObject({ status: 404 });
    expect(mocks.promoteFromAdmin).not.toHaveBeenCalled();
    expect(mocks.runUseCase).not.toHaveBeenCalled();
  });
});

describe("promoteToCrew", () => {
  it("is an admin's, and logs the role", async () => {
    mocks.crewPromoteFromAdmin.mockResolvedValue({ before: ["customer"], after: ["crew"] });
    await promoteToCrew(CAPTAIN, { adminNotes: "Stew" });
    expect(mocks.crewPromoteFromAdmin).toHaveBeenCalledWith(CAPTAIN, { adminNotes: "Stew" });
    expect(mocks.runUseCase).toHaveBeenCalledWith(
      { name: "recordRoleChange" },
      { userId: CAPTAIN, before: ["customer"], after: ["crew"] },
      expect.objectContaining({ kind: "STAFF" })
    );
    mocks.user = person(["broker"]);
    await expect(promoteToCrew(CAPTAIN, {})).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("endJob", () => {
  /** The use case finds trips 1006 and 1007; the role then goes; then the log. */
  function stopping(trips: number[] = [1006, 1007]) {
    mocks.runUseCase.mockImplementation(async (useCase: { name: string }) => {
      mocks.calls.push(useCase.name);
      return useCase.name === "takeOffUpcoming" ? { trips } : { changed: true };
    });
    mocks.removeUserRole.mockImplementation(async () => {
      mocks.calls.push("removeUserRole");
      return { before: ["captain"], after: ["customer"] };
    });
  }

  it("takes them off their trips, then removes the role, then logs it, and names the trips", async () => {
    stopping();
    await expect(endJob({ userId: CAPTAIN, job: "captain" })).resolves.toEqual({
      trips: ["KOS-1006", "KOS-1007"],
    });
    expect(mocks.calls).toEqual(["takeOffUpcoming", "removeUserRole", "recordRoleChange"]);
    expect(mocks.runUseCase).toHaveBeenNthCalledWith(
      1,
      { name: "takeOffUpcoming" },
      { userId: CAPTAIN, job: "captain" },
      expect.objectContaining({ kind: "STAFF", roles: ["admin"] })
    );
    expect(mocks.removeUserRole).toHaveBeenCalledWith(CAPTAIN, "captain");
    expect(mocks.runUseCase).toHaveBeenNthCalledWith(
      2,
      { name: "recordRoleChange" },
      { userId: CAPTAIN, before: ["captain"], after: ["customer"] },
      expect.objectContaining({ kind: "STAFF" })
    );
  });

  it("does the same for crew, and a super admin may too", async () => {
    stopping([]);
    mocks.user = person(["admin", "superadmin"]);
    await expect(endJob({ userId: CAPTAIN, job: "crew" })).resolves.toEqual({ trips: [] });
    expect(mocks.removeUserRole).toHaveBeenCalledWith(CAPTAIN, "crew");
  });

  it("leaves the role alone when the trips part fails", async () => {
    mocks.runUseCase.mockRejectedValue(
      new UserFacingError("They were just put on another trip: try again.", 409)
    );
    await expect(endJob({ userId: CAPTAIN, job: "captain" })).rejects.toThrow(/try again/);
    expect(mocks.removeUserRole).not.toHaveBeenCalled();
    expect(mocks.runUseCase).toHaveBeenCalledTimes(1);
  });

  it("is a 404 for someone who isn't there, with nothing logged", async () => {
    stopping([]);
    mocks.removeUserRole.mockResolvedValue(null);
    await expect(endJob({ userId: CAPTAIN, job: "captain" })).rejects.toMatchObject({
      status: 404,
    });
    expect(mocks.runUseCase).toHaveBeenCalledTimes(1);
  });

  it("is Operations' too: they put captains and crew on trips", async () => {
    stopping();
    mocks.user = person(["ops"]);
    await expect(endJob({ userId: CAPTAIN, job: "captain" })).resolves.toEqual({
      trips: ["KOS-1006", "KOS-1007"],
    });
    expect(mocks.calls).toEqual(["takeOffUpcoming", "removeUserRole", "recordRoleChange"]);
  });

  it("isn't a broker's, a captain's, crew's, a guest's, Finance's or Marketing's", async () => {
    stopping();
    for (const roles of [
      ["broker"],
      ["captain"],
      ["crew"],
      ["customer"],
      ["finance"],
      ["marketing"],
    ] as Role[][]) {
      mocks.user = person(roles);
      await expect(endJob({ userId: CAPTAIN, job: "captain" })).rejects.toBeInstanceOf(
        AccessDenied
      );
    }
    mocks.user = null;
    await expect(endJob({ userId: CAPTAIN, job: "captain" })).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.calls).toEqual([]);
  });

  it("names a bad id or job, and changes nothing", async () => {
    stopping();
    for (const raw of [
      { userId: "not-a-user", job: "captain" },
      { userId: CAPTAIN, job: "broker" },
      { userId: CAPTAIN },
      null,
    ]) {
      await expect(endJob(raw)).rejects.toBeInstanceOf(InvalidFields);
    }
    const error = (await endJob({ userId: CAPTAIN, job: "owner" }).catch(
      (e: unknown) => e
    )) as InvalidFields;
    expect(error.fieldErrors.job?.[0]).toBe("Pick captain or crew.");
    expect(mocks.calls).toEqual([]);
  });
});

describe("updateCaptainDetails", () => {
  it("saves one row, parsed", async () => {
    await updateCaptainDetails(CAPTAIN, { licenseType: "  USCG Master ", maxPassengers: 12 });
    expect(mocks.updateDetails).toHaveBeenCalledWith(CAPTAIN, {
      licenseType: "USCG Master",
      maxPassengers: 12,
    });
  });

  it("is for the team who edit logins: brokers, captains, guests, Finance and Marketing can't", async () => {
    for (const roles of [
      ["broker"],
      ["captain"],
      ["customer"],
      ["finance"],
      ["marketing"],
    ] as Role[][]) {
      mocks.user = person(roles);
      await expect(updateCaptainDetails(CAPTAIN, { licenseType: "OUPV" })).rejects.toBeInstanceOf(
        AccessDenied
      );
    }
    expect(mocks.updateDetails).not.toHaveBeenCalled();
  });

  it("refuses an id that isn't one", async () => {
    await expect(
      updateCaptainDetails("not-a-user", { licenseType: "OUPV" })
    ).rejects.toBeInstanceOf(UserFacingError);
    expect(mocks.updateDetails).not.toHaveBeenCalled();
  });

  it("names the field that's wrong", async () => {
    const error = await updateCaptainDetails(CAPTAIN, { licenseExpiry: "2027-02-30" }).catch(
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(InvalidFields);
    expect((error as InvalidFields).fieldErrors.licenseExpiry?.[0]).toMatch(/day/);
    expect(mocks.updateDetails).not.toHaveBeenCalled();
  });

  it("can't touch the status: activating stays Make a captain's", async () => {
    await expect(updateCaptainDetails(CAPTAIN, { status: "ACTIVE" })).rejects.toBeInstanceOf(
      InvalidFields
    );
  });

  it("lets an admin change what KOS usually pays them", async () => {
    await updateCaptainDetails(CAPTAIN, { defaultTripCostCents: 35_000 });
    expect(mocks.updateDetails).toHaveBeenCalledWith(CAPTAIN, { defaultTripCostCents: 35_000 });
  });

  it("refuses the usual trip pay, even a clear, to a role without KOS's economics", async () => {
    mocks.withheld = { trip: ["view-economics"] };
    for (const cents of [35_000, null]) {
      await expect(
        updateCaptainDetails(CAPTAIN, { defaultTripCostCents: cents })
      ).rejects.toBeInstanceOf(AccessDenied);
    }
    expect(mocks.updateDetails).not.toHaveBeenCalled();
    // The rest of the details are still theirs to change.
    await updateCaptainDetails(CAPTAIN, { maxPassengers: 6 });
    expect(mocks.updateDetails).toHaveBeenCalledWith(CAPTAIN, { maxPassengers: 6 });
  });

  it("refuses the usual trip pay to a role that sees it but can't edit trips", async () => {
    mocks.withheld = { trip: ["edit"] };
    await expect(
      updateCaptainDetails(CAPTAIN, { defaultTripCostCents: 35_000 })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.updateDetails).not.toHaveBeenCalled();
  });

  it("lets Operations change a captain's details but never their usual trip pay", async () => {
    mocks.user = person(["ops"]);
    await expect(
      updateCaptainDetails(CAPTAIN, { defaultTripCostCents: 35_000 })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.updateDetails).not.toHaveBeenCalled();
    await updateCaptainDetails(CAPTAIN, { maxPassengers: 8 });
    expect(mocks.updateDetails).toHaveBeenCalledWith(CAPTAIN, { maxPassengers: 8 });
  });
});
