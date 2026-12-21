import { describe, expect, it } from "vitest";
import { holdsAdminPortal, rolesCan, statement, type PermissionRequest } from "./permissions";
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

  it("still lets an admin make someone a captain or crew (Better Auth's set-role)", () => {
    expect(admin({ user: ["set-role"] })).toBe(true);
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

  it("lets admins open the admin portal, and nobody else", () => {
    expect(holdsAdminPortal(["admin"])).toBe(true);
    expect(holdsAdminPortal(["admin", "superadmin"])).toBe(true);
    expect(holdsAdminPortal(["superadmin"])).toBe(true);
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
