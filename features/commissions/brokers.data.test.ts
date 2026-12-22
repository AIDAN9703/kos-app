import { beforeEach, describe, expect, it, vi } from "vitest";
import { holdsAdminPortal } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, InvalidFields, UserFacingError } from "@/shared/lib/errors";

/**
 * Add person > Broker's door (addBroker), with the database and Better Auth
 * stood in: only a super admin adds a broker; an email that's already a
 * login's is refused before anything is made, pointing to that person; the
 * set-up email goes only once the broker record and rate saved; every super
 * admin is told about the new broker, even when the record didn't save.
 */

const mocks = vi.hoisted(() => ({
  user: null as SessionUser | null,
  login: null as {
    id: string;
    roles: string[];
    deactivated: boolean;
    emailVerified: boolean;
  } | null,
  createUser: vi.fn(),
  sendPasswordEmail: vi.fn(),
  runUseCase: vi.fn(),
  alert: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("./queries/brokers.reads", () => ({ findLoginByEmail: async () => mocks.login }));
vi.mock("@/features/users/user.service", () => ({
  userService: { createUser: mocks.createUser, sendPasswordEmail: mocks.sendPasswordEmail },
}));
vi.mock("@/features/customers/use-cases", () => ({ linkCustomerToUser: { name: "link" } }));
vi.mock("@/features/messaging/access-alerts", () => ({ alertAccessChange: mocks.alert }));
vi.mock("./use-cases", () => ({
  addBrokerLogin: { name: "addBrokerLogin" },
  deleteBroker: {},
  setBrokerActive: {},
  updateBroker: {},
}));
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

const { addBroker, EmailHasLogin } = await import("./brokers.data");

const staff = (roles: SessionUser["roles"]): SessionUser => ({
  id: "me",
  email: "me@kos.test",
  name: "Me",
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
  isCaptain: false,
  isCrew: false,
});

const input = {
  firstName: "Dana",
  lastName: "Reyes",
  email: "Dana@Example.com",
  phoneNumber: null,
  commissionPercent: "10",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.user = staff(["admin", "superadmin"]);
  mocks.login = null;
  mocks.createUser.mockResolvedValue({ id: "u-new", email: "dana@example.com" });
  mocks.runUseCase.mockImplementation(async (useCase: { name: string }) =>
    useCase.name === "addBrokerLogin" ? { brokerId: "b-new", reused: false } : undefined
  );
});

describe("addBroker", () => {
  it("makes the login with the broker role, then the record and rate, then the set-up email", async () => {
    expect(await addBroker(input)).toEqual({
      userId: "u-new",
      brokerId: "b-new",
      reused: false,
      emailed: true,
      accessIncomplete: false,
    });
    expect(mocks.createUser).toHaveBeenCalledWith({
      firstName: "Dana",
      lastName: "Reyes",
      email: "dana@example.com",
      phoneNumber: null,
      roles: ["broker"],
    });
    expect(mocks.runUseCase).toHaveBeenCalledWith(
      expect.objectContaining({ name: "addBrokerLogin" }),
      { userId: "u-new", rateBps: 1000 },
      expect.objectContaining({ kind: "STAFF", userId: "me" })
    );
    expect(mocks.sendPasswordEmail).toHaveBeenCalledWith("dana@example.com");
    // The super admins hear who was added as a broker, and by whom.
    expect(mocks.alert).toHaveBeenCalledWith({
      kind: "invited",
      person: { id: "u-new", name: "Dana Reyes", email: "dana@example.com" },
      by: { name: "Me", email: "me@kos.test" },
      before: [],
      after: ["broker"],
      at: expect.any(Date),
    });
  });

  it("is for super admins only", async () => {
    for (const roles of [["admin"], ["broker"]] as SessionUser["roles"][]) {
      mocks.user = staff(roles);
      await expect(addBroker(input)).rejects.toBeInstanceOf(AccessDenied);
    }
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it("needs a rate", async () => {
    await expect(addBroker({ ...input, commissionPercent: "" })).rejects.toBeInstanceOf(
      InvalidFields
    );
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("refuses an email that's already a login's, says what to do, and makes nothing", async () => {
    const cases: [{ roles: string[]; deactivated: boolean; emailVerified: boolean }, string][] = [
      [
        { roles: ["customer"], deactivated: false, emailVerified: true },
        "They already have a login: open their page and turn on Broker in Access.",
      ],
      [
        { roles: ["broker"], deactivated: false, emailVerified: true },
        "They're already a broker: open their page.",
      ],
      [
        { roles: ["admin"], deactivated: false, emailVerified: true },
        "That's a KOS team login, and admins don't earn commission.",
      ],
      [
        { roles: ["captain"], deactivated: true, emailVerified: true },
        "They already have a login, and it's deactivated: open their page, reactivate it, then turn on Broker in Access.",
      ],
      [
        { roles: ["customer"], deactivated: false, emailVerified: false },
        "They already have a login, but haven't confirmed its email: once they've signed in, open their page and turn on Broker in Access.",
      ],
    ];
    for (const [login, message] of cases) {
      mocks.login = { id: "u-old", ...login };
      const refused = await addBroker(input).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(EmailHasLogin);
      expect(refused).toMatchObject({ personId: "u-old", fieldErrors: { email: [message] } });
    }
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.runUseCase).not.toHaveBeenCalled();
    expect(mocks.sendPasswordEmail).not.toHaveBeenCalled();
  });

  it("sends no email when the record didn't save, and says the access is incomplete", async () => {
    mocks.runUseCase.mockImplementation(async (useCase: { name: string }) => {
      if (useCase.name === "addBrokerLogin") throw new Error("boom");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await addBroker(input)).toMatchObject({
      userId: "u-new",
      brokerId: null,
      emailed: false,
      accessIncomplete: true,
    });
    expect(mocks.sendPasswordEmail).not.toHaveBeenCalled();
    // The login holds the broker role either way: the super admins still hear.
    expect(mocks.alert).toHaveBeenCalledTimes(1);
  });

  it("points to the login made at the same moment when Better Auth says the email is taken", async () => {
    mocks.createUser.mockImplementation(async () => {
      mocks.login = { id: "u-race", roles: ["customer"], deactivated: false, emailVerified: true };
      throw new UserFacingError("Someone already has an account with this email.", 409);
    });
    await expect(addBroker(input)).rejects.toMatchObject({ personId: "u-race" });
    expect(mocks.sendPasswordEmail).not.toHaveBeenCalled();
    expect(mocks.alert).not.toHaveBeenCalled();
  });
});
