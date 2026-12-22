import { describe, expect, it } from "vitest";
import {
  claimsTrips,
  holdsAdminPortal,
  PORTAL_ROLES,
  roles,
  rolesCan,
  rolesHolding,
  statement,
  TRIP_CLAIM_ROLES,
  type PermissionRequest,
  type Role,
} from "./permissions";
import { toSessionUser } from "./session-user";

/**
 * Admin and super admin (stored together, "admin,superadmin"). An admin runs
 * the business day to day; only a super admin moves money out, sets broker
 * rates, changes settings, changes the team, or sees and enters the company's
 * own income and overhead.
 */
describe("the admin and super admin roles", () => {
  const admin = (request: PermissionRequest) => rolesCan(["admin"], request);
  const superAdmin = (request: PermissionRequest) => rolesCan(["admin", "superadmin"], request);

  /** Only a super admin's. */
  const FOUNDERS_ONLY: PermissionRequest[] = [
    { payment: ["refund"] },
    { payout: ["manage"] },
    { commission: ["manage"] },
    { settings: ["edit"] },
    { team: ["manage"] },
    { company: ["view"] },
    { company: ["manage"] },
  ];

  it("lets an admin work trips, leads, guests, owners and boats, and record money in", () => {
    expect(admin({ trip: [...statement.trip] })).toBe(true);
    expect(admin({ inquiry: ["view-all", "assign"] })).toBe(true);
    expect(admin({ payment: ["record-manual", "correct"] })).toBe(true);
    expect(admin({ payout: ["view"], commission: ["view-all"], settings: ["view"] })).toBe(true);
    expect(admin({ owner: ["edit"], boat: ["edit", "block"], customer: ["edit"] })).toBe(true);
  });

  // Until 2026-12-22 an admin held all of Better Auth's admin set. They keep set-role, which
  // lets them make any login a captain or crew (crewJobsLockedFor, and a broker's record in
  // recordRoleChange); impersonating, setting a password and the session statements are used
  // by no screen, so an admin holds none of them.
  it("still lets an admin make someone a captain or crew (Better Auth's set-role)", () => {
    expect(admin({ user: ["set-role"] })).toBe(true);
    expect(admin({ user: ["create", "update"], trip: ["confirm"] })).toBe(true);
    const NOT_AN_ADMINS: PermissionRequest[] = [
      { user: ["impersonate"] },
      { user: ["impersonate-admins"] },
      { user: ["set-password"] },
      { session: ["list"] },
      { session: ["revoke"] },
      { session: ["delete"] },
    ];
    for (const request of NOT_AN_ADMINS) {
      expect(admin(request), JSON.stringify(request)).toBe(false);
    }
    // A super admin keeps them all.
    expect(superAdmin({ user: ["set-role", "impersonate", "set-password"] })).toBe(true);
    expect(superAdmin({ session: ["list", "revoke", "delete"] })).toBe(true);
  });

  it("keeps the Better Auth user statements an admin's doors use", () => {
    expect(
      admin({ user: ["list", "get", "create", "update", "set-email", "set-role", "ban", "delete"] })
    ).toBe(true);
  });

  it("gives admins and super admins the staff statements other staff roles won't all get", () => {
    // Opening the admin portal; deleting a guest record; an owner's team (making someone an
    // Owner, or putting a staff login in an owner); changing the email a login signs in with.
    const KEPT: PermissionRequest[] = [
      { portal: ["admin"] },
      { customer: ["delete"] },
      { owner: ["members"] },
      // Moving boats between owners when who is paid moves with them.
      { owner: ["move-boats"] },
      { user: ["set-email", "delete"] },
      // What sets KOS's margin on a boat: rates and nets, markup, cleaning fee, add-on costs.
      { boat: ["edit-rates"] },
    ];
    for (const request of KEPT) {
      expect(admin(request)).toBe(true);
      expect(superAdmin(request)).toBe(true);
      expect(rolesCan(["broker"], request)).toBe(false);
    }
  });

  it("lets the staff open the admin portal, and nobody else", () => {
    expect(holdsAdminPortal(["admin"])).toBe(true);
    expect(holdsAdminPortal(["admin", "superadmin"])).toBe(true);
    expect(holdsAdminPortal(["superadmin"])).toBe(true);
    for (const role of ["ops", "finance", "marketing"] as const) {
      expect(holdsAdminPortal([role])).toBe(true);
    }
    for (const role of ["broker", "captain", "crew", "customer"] as const) {
      expect(holdsAdminPortal([role])).toBe(false);
    }
  });

  it("keeps refunds, owner payouts, broker rates, settings, the team and the company's own money for super admins", () => {
    for (const request of FOUNDERS_ONLY) {
      expect(admin(request)).toBe(false);
      expect(superAdmin(request)).toBe(true);
    }
  });

  it("gives a super admin everything an admin has, on its own too", () => {
    expect(rolesCan(["superadmin"], { trip: ["view-all"], payment: ["refund"] })).toBe(true);
  });

  it("counts a super admin as an admin for the admin doors, even without the admin role", () => {
    const row = { id: "u1", email: "luke@kos.test", name: "Luke", emailVerified: true };
    expect(toSessionUser({ ...row, role: "admin,superadmin" }, false)).toMatchObject({
      isAdmin: true,
      isSuperAdmin: true,
    });
    expect(toSessionUser({ ...row, role: "superadmin" }, false).isAdmin).toBe(true);
    expect(toSessionUser({ ...row, role: "admin" }, false).isSuperAdmin).toBe(false);
  });
});

/**
 * The admin portal goes by the permission (portal:admin), not by the Admin
 * label: isStaff, PORTAL_ROLES and TRIP_CLAIM_ROLES. The portal's roles are
 * admin, super admin and the department roles (Operations, Finance,
 * Marketing); admins and super admins keep exactly the doors they had.
 */
describe("the role lists worked out from the role table", () => {
  const ALL = Object.keys(roles) as Role[];
  const row = { id: "u1", email: "someone@example.com", name: "Someone", emailVerified: true };

  it("names the staff roles as the roles that open the admin portal", () => {
    expect(PORTAL_ROLES).toEqual(["admin", "superadmin", "ops", "finance", "marketing"]);
  });

  it("names admin, super admin and Operations as the roles a trip can be given to (trip:claim)", () => {
    expect(TRIP_CLAIM_ROLES).toEqual(["admin", "superadmin", "ops"]);
    for (const role of ["broker", "finance", "marketing"] as const) {
      expect(rolesCan([role], { trip: ["claim"] }), role).toBe(false);
    }
  });

  it("agrees, role by role, with holdsAdminPortal and claimsTrips", () => {
    for (const role of ALL) {
      expect(PORTAL_ROLES.includes(role), role).toBe(holdsAdminPortal([role]));
      expect(TRIP_CLAIM_ROLES.includes(role), role).toBe(claimsTrips([role]));
    }
  });

  it("asks each role on its own, in the role table's order", () => {
    expect(rolesHolding({ trip: ["view"] })).toEqual([
      "admin",
      "superadmin",
      "ops",
      "finance",
      "broker",
    ]);
    expect(rolesHolding({ payment: ["refund"] })).toEqual(["superadmin"]);
    expect(rolesHolding({ portal: ["admin"], trip: ["claim"] })).toEqual([
      "admin",
      "superadmin",
      "ops",
    ]);
    expect(rolesHolding({ team: ["manage"], commission: ["view-own"] })).toEqual(["superadmin"]);
  });

  it("makes staff (isStaff) the Admin label's logins and the department roles", () => {
    for (const role of ["ops", "finance", "marketing"]) {
      const user = toSessionUser({ ...row, role }, false);
      expect(user.isStaff, role).toBe(true);
      expect(user.isAdmin, role).toBe(false);
    }
  });

  it("makes staff (isStaff) exactly the logins the Admin label names, among the older roles", () => {
    for (const role of [
      "admin",
      "admin,superadmin",
      "superadmin",
      "broker",
      "captain",
      "crew",
      "captain,crew",
      "customer",
      "",
      "owner", // retired: dropped
    ]) {
      const user = toSessionUser({ ...row, role }, false);
      expect(user.isStaff, role).toBe(user.isAdmin);
    }
    expect(toSessionUser({ ...row, role: "admin" }, false).isStaff).toBe(true);
    expect(toSessionUser({ ...row, role: "broker" }, false).isStaff).toBe(false);
  });
});
