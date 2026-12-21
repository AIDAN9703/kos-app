import { describe, expect, it } from "vitest";
import { rolesCan, type Role } from "@/shared/lib/auth/permissions";
import {
  carriesOwnerPay,
  contactGetsOwnerPay,
  memberChangeNeedsOwnerMembers,
  membershipNeedsOwnerMembers,
  MOVE_BOATS,
  MOVE_OWNER_PAY,
  OPEN_AS_OWNER,
  OWNER_MEMBERS,
  OWNER_MONEY,
  ownerContactChanges,
} from "./staff-access";

/**
 * An owner's money and team behind money permissions (staff roles spec 1, 2
 * and 5): nothing changes for today's admins and super admins, brokers get
 * none of it, and moving who is paid stays with admins and super admins.
 */
const ADMIN: Role[] = ["admin"];
const SUPER_ADMIN: Role[] = ["admin", "superadmin"];
const BROKER: Role[] = ["broker"];

describe("Open as owner", () => {
  it("is for whoever sees owners and their money: admins and super admins", () => {
    for (const roles of [ADMIN, SUPER_ADMIN]) {
      expect(rolesCan(roles, OPEN_AS_OWNER)).toBe(true);
      expect(rolesCan(roles, OWNER_MONEY)).toBe(true);
    }
  });

  it("asks for the money permissions as well as owner:view", () => {
    expect(OPEN_AS_OWNER).toMatchObject({ owner: ["view"], ...OWNER_MONEY });
    for (const roles of [BROKER, ["captain"], ["customer"]] as Role[][]) {
      expect(rolesCan(roles, OPEN_AS_OWNER)).toBe(false);
      expect(rolesCan(roles, OWNER_MONEY)).toBe(false);
    }
  });
});

describe("an owner's team (owner:members)", () => {
  it("is needed to make someone an Owner, with or without a login", () => {
    expect(membershipNeedsOwnerMembers({ role: "OWNER", loginRoles: null })).toBe(true);
    expect(membershipNeedsOwnerMembers({ role: "OWNER", loginRoles: ["customer"] })).toBe(true);
  });

  it("is needed for any role when the login opens the admin portal", () => {
    expect(membershipNeedsOwnerMembers({ role: "MANAGER", loginRoles: ["admin"] })).toBe(true);
    expect(
      membershipNeedsOwnerMembers({ role: "MANAGER", loginRoles: ["admin", "superadmin"] })
    ).toBe(true);
  });

  it("isn't needed for a Manager from outside the team (a new person, a guest, a broker)", () => {
    expect(membershipNeedsOwnerMembers({ role: "MANAGER", loginRoles: null })).toBe(false);
    expect(membershipNeedsOwnerMembers({ role: "MANAGER", loginRoles: ["customer"] })).toBe(false);
    expect(membershipNeedsOwnerMembers({ role: "MANAGER", loginRoles: ["broker"] })).toBe(false);
  });

  it("is held by admins and super admins", () => {
    expect(rolesCan(ADMIN, OWNER_MEMBERS)).toBe(true);
    expect(rolesCan(SUPER_ADMIN, OWNER_MEMBERS)).toBe(true);
    expect(rolesCan(BROKER, OWNER_MEMBERS)).toBe(false);
  });
});

describe("changing a member (owner:members)", () => {
  it("is needed to take an Owner out of the role, or out of the owner", () => {
    expect(memberChangeNeedsOwnerMembers({ from: "OWNER", to: "MANAGER", loginRoles: null })).toBe(
      true
    );
    expect(
      memberChangeNeedsOwnerMembers({ from: "OWNER", to: null, loginRoles: ["customer"] })
    ).toBe(true);
  });

  it("is needed to make one, or to invite one (from: null)", () => {
    expect(memberChangeNeedsOwnerMembers({ from: "MANAGER", to: "OWNER", loginRoles: null })).toBe(
      true
    );
    expect(memberChangeNeedsOwnerMembers({ from: null, to: "OWNER", loginRoles: null })).toBe(true);
  });

  it("is needed for any role of a login that opens the admin portal, but not to remove one", () => {
    expect(
      memberChangeNeedsOwnerMembers({ from: null, to: "MANAGER", loginRoles: ["admin"] })
    ).toBe(true);
    expect(
      memberChangeNeedsOwnerMembers({ from: "MANAGER", to: null, loginRoles: ["admin"] })
    ).toBe(false);
  });

  it("isn't needed for a Manager from outside the team: invited, or taken out", () => {
    expect(memberChangeNeedsOwnerMembers({ from: null, to: "MANAGER", loginRoles: null })).toBe(
      false
    );
    expect(
      memberChangeNeedsOwnerMembers({ from: "MANAGER", to: null, loginRoles: ["customer"] })
    ).toBe(false);
  });
});

describe("an owner's contact while nobody is in the Owner role", () => {
  it("gets the owner's pay until someone in the Owner role can be emailed", () => {
    expect(contactGetsOwnerPay([])).toBe(true);
    // A stand-in login address reaches nobody, and neither does an empty one.
    expect(contactGetsOwnerPay(["leo.captain@kos.placeholder", null, " "])).toBe(true);
    expect(contactGetsOwnerPay(["sam@bayview.test"])).toBe(false);
    expect(contactGetsOwnerPay(["leo@kos.placeholder", "Sam@Bayview.test"])).toBe(false);
  });

  it("changes only when the address or number really changes", () => {
    const stored = { contactEmail: "sam@bayview.test", contactPhone: "(305) 555-0172" };
    expect(
      ownerContactChanges(stored, {
        contactEmail: " SAM@bayview.test ",
        contactPhone: "305-555-0172",
      })
    ).toEqual([]);
    // Left off the form: no change.
    expect(ownerContactChanges(stored, {})).toEqual([]);
    expect(
      ownerContactChanges(stored, { contactEmail: "ops@kos.test", contactPhone: null })
    ).toEqual([
      { field: "email", from: "sam@bayview.test", to: "ops@kos.test" },
      { field: "phone", from: "(305) 555-0172", to: null },
    ]);
  });

  it("is a change from nothing for a new owner", () => {
    const none = { contactEmail: null, contactPhone: null };
    expect(ownerContactChanges(none, { contactEmail: null, contactPhone: null })).toEqual([]);
    expect(ownerContactChanges(none, { contactEmail: "sam@bayview.test" })).toEqual([
      { field: "email", from: null, to: "sam@bayview.test" },
    ]);
  });
});

describe("moving boats between owners", () => {
  it("is an admin's and a super admin's, as today: it moves who is paid", () => {
    for (const roles of [ADMIN, SUPER_ADMIN]) {
      expect(rolesCan(roles, MOVE_BOATS)).toBe(true);
      expect(rolesCan(roles, MOVE_OWNER_PAY)).toBe(true);
    }
    expect(rolesCan(BROKER, MOVE_BOATS)).toBe(false);
    expect(rolesCan(BROKER, MOVE_OWNER_PAY)).toBe(false);
  });

  it("asks for owner:move-boats, not owner:edit alone or a super admin's payout:manage", () => {
    expect(MOVE_OWNER_PAY).toEqual({ owner: ["move-boats"] });
    expect(MOVE_BOATS).toEqual({ owner: ["edit", "move-boats"] });
  });

  it("counts a trip boat as carrying owner pay only with an amount set", () => {
    expect(carriesOwnerPay({ ownerPayCents: 85_000 })).toBe(true);
    expect(carriesOwnerPay({ ownerPayCents: 1 })).toBe(true);
    expect(carriesOwnerPay({ ownerPayCents: 0 })).toBe(false);
    expect(carriesOwnerPay({ ownerPayCents: null })).toBe(false);
  });
});
