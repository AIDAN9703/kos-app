import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, InvalidFields, UserFacingError } from "@/shared/lib/errors";

/**
 * The Captain details door (updateCaptainDetails): admins only, a real user
 * id, and nothing reaches the profile that the schema didn't pass. And Make
 * a captain stays an admin's, not only a super admin's (promoteToCaptain).
 */

const mocks = vi.hoisted(() => ({
  user: null as SessionUser | null,
  updateDetails: vi.fn(),
  promoteFromAdmin: vi.fn(),
  runUseCase: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/features/profiles/captain-profile.service", () => ({
  captainProfileService: {
    updateDetails: mocks.updateDetails,
    promoteFromAdmin: mocks.promoteFromAdmin,
  },
}));
vi.mock("@/features/profiles/crew-profile.service", () => ({ crewProfileService: {} }));
vi.mock("@/features/users/use-cases", () => ({ recordRoleChange: { name: "recordRoleChange" } }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: mocks.runUseCase }));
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

const { promoteToCaptain, updateCaptainDetails } = await import("./profiles.data");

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
  mocks.updateDetails.mockReset();
  mocks.promoteFromAdmin.mockReset();
  mocks.runUseCase.mockReset();
});

describe("promoteToCaptain", () => {
  it("lets an admin who isn't a super admin make someone a captain, and logs it", async () => {
    mocks.promoteFromAdmin.mockResolvedValue({ before: ["customer"], after: ["captain"] });
    await promoteToCaptain(CAPTAIN, { uscgLicensed: true });
    expect(mocks.promoteFromAdmin).toHaveBeenCalledWith(
      CAPTAIN,
      expect.objectContaining({ uscgLicensed: true }),
      mocks.user!.id
    );
    expect(mocks.runUseCase).toHaveBeenCalledWith(
      { name: "recordRoleChange" },
      { userId: CAPTAIN, before: ["customer"], after: ["captain"] },
      expect.objectContaining({ kind: "STAFF", roles: ["admin"] })
    );
  });

  it("isn't a broker's", async () => {
    mocks.user = person(["broker"]);
    await expect(promoteToCaptain(CAPTAIN, { uscgLicensed: true })).rejects.toBeInstanceOf(
      AccessDenied
    );
    expect(mocks.promoteFromAdmin).not.toHaveBeenCalled();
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

  it("is for admins: brokers, captains and guests can't", async () => {
    for (const roles of [["broker"], ["captain"], ["customer"]] as Role[][]) {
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
});
