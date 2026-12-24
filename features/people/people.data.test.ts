import { beforeEach, describe, expect, it, vi } from "vitest";
import { holdsAdminPortal } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";

/**
 * The Directory's two doors that write, with the database, the use cases and
 * the session stood in: Unsubscribe on a person's page (whose it is, and what
 * it records), and Add person when they are already on the mailing list.
 */
const m = vi.hoisted(() => ({
  user: null as SessionUser | null,
  runUseCase: vi.fn(),
  isListOnly: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/customers/use-cases", () => ({
  findOrCreateCustomer: "findOrCreateCustomer",
  recordConsent: "recordConsent",
}));
vi.mock("@/features/customers/queries/list-only.reads", async (original) => ({
  ...(await original<typeof import("@/features/customers/queries/list-only.reads")>()),
  isListOnlyCustomer: m.isListOnly,
}));
vi.mock("@/features/users/user.service", () => ({ userService: {} }));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async (request: Parameters<typeof rolesCan>[1]) => {
      if (!m.user) throw new AccessDenied("Sign in first.", 401);
      if (!rolesCan(m.user.roles, request)) throw new AccessDenied("Not allowed.");
      return m.user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const { addGuest, unsubscribePerson } = await import("./people.data");

const as = (roles: SessionUser["roles"]): SessionUser => ({
  id: "staff-dana",
  email: "dana@kos.test",
  name: "Dana",
  firstName: "Dana",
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

const ID = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.resetAllMocks();
  m.user = as(["ops"]);
});

describe("unsubscribePerson", () => {
  it("records a no from the staff member who pressed it", async () => {
    const kinds = ["MARKETING_EMAIL", "SMS_MARKETING"] as const;
    for (const from of kinds) await unsubscribePerson({ customerId: ID, from });
    expect(m.runUseCase.mock.calls).toEqual(
      kinds.map((kind) => [
        "recordConsent",
        { customerId: ID, kind, given: false, source: "staff:staff-dana" },
        { kind: "STAFF", userId: "staff-dana", roles: ["ops"] },
      ])
    );
  });

  it("is the team's: not a broker's, even for their own client, nor a guest's", async () => {
    m.user = as(["broker"]);
    const robin = { customerId: ID, from: "MARKETING_EMAIL" };
    await expect(unsubscribePerson(robin)).rejects.toThrow("Only the KOS team can do that.");
    m.user = as(["customer"]);
    await expect(unsubscribePerson(robin)).rejects.toThrow(AccessDenied);
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("checks the id, and never touches trip texts", async () => {
    await expect(
      unsubscribePerson({ customerId: "robin", from: "MARKETING_EMAIL" })
    ).rejects.toMatchObject({
      fieldErrors: { customerId: ["That person's id isn't valid."] },
    });
    await expect(unsubscribePerson({ customerId: ID, from: "SMS" })).rejects.toMatchObject({
      fieldErrors: { from: [expect.any(String)] },
    });
    expect(m.runUseCase).not.toHaveBeenCalled();
  });
});

describe("addGuest", () => {
  const robin = { name: "Robin", email: "robin@example.com", phone: "" };

  it("says when someone already here is only on the mailing list", async () => {
    m.runUseCase.mockResolvedValue({ customerId: ID, created: false, matchedBy: "email" });
    m.isListOnly.mockResolvedValue(true);
    expect(await addGuest(robin)).toEqual({ customerId: ID, created: false, listOnly: true });
  });

  it("doesn't ask about someone new", async () => {
    m.runUseCase.mockResolvedValue({ customerId: ID, created: true, matchedBy: null });
    expect(await addGuest(robin)).toEqual({ customerId: ID, created: true, listOnly: false });
    expect(m.isListOnly).not.toHaveBeenCalled();
  });
});
