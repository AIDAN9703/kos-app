import { describe, expect, it } from "vitest";
import type { Role } from "@/shared/lib/auth/permissions";
import { crewJobsLockedFor, emailWouldChange, isOwnLogin, loginLockedFor } from "./login-guard";

/**
 * Who may change someone's login (staff roles spec, money 3): someone
 * else's staff or broker login is a super admin's (team:manage), so a new
 * email and a password link can't take over a founder's account; an owner's
 * team's logins need owner:members (admins and super admins, as today), so
 * staff without it can't take over an owner's portal and its money.
 */
describe("isOwnLogin", () => {
  const me = { id: "5b0f3a2e-8f9c-4d1a-9a57-0c2d3e4f5a6b" };

  it("knows your own id in any case, as the database does", () => {
    expect(isOwnLogin(me.id, me)).toBe(true);
    expect(isOwnLogin(me.id.toUpperCase(), me)).toBe(true);
  });

  it("knows someone else's id is not yours", () => {
    expect(isOwnLogin("0f6c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f", me)).toBe(false);
  });
});

describe("loginLockedFor", () => {
  const admin = { isSelf: false, mayManageTeam: false, mayManageOwnerTeams: true };
  const superAdmin = { isSelf: false, mayManageTeam: true, mayManageOwnerTeams: true };
  /** Staff with neither (no such role yet: Operations will be one). */
  const otherStaff = { isSelf: false, mayManageTeam: false, mayManageOwnerTeams: false };

  it("locks someone else's staff or broker login for an admin", () => {
    expect(loginLockedFor({ ...admin, roles: ["admin", "superadmin"], onOwnerTeam: false })).toBe(
      true
    );
    expect(loginLockedFor({ ...admin, roles: ["broker"], onOwnerTeam: false })).toBe(true);
    // On an owner's team too: still a broker's login.
    expect(loginLockedFor({ ...admin, roles: ["broker"], onOwnerTeam: true })).toBe(true);
  });

  it("leaves an admin the login of someone on an owner's team, as today", () => {
    expect(loginLockedFor({ ...admin, roles: ["customer"], onOwnerTeam: true })).toBe(false);
  });

  it("locks an owner's team's logins for staff without owner:members", () => {
    expect(loginLockedFor({ ...otherStaff, roles: ["customer"], onOwnerTeam: true })).toBe(true);
    expect(loginLockedFor({ ...otherStaff, roles: ["customer"], onOwnerTeam: false })).toBe(false);
  });

  it("leaves an admin guests, captains and crew", () => {
    expect(loginLockedFor({ ...admin, roles: ["customer"], onOwnerTeam: false })).toBe(false);
    expect(loginLockedFor({ ...admin, roles: ["captain", "crew"], onOwnerTeam: false })).toBe(
      false
    );
  });

  it("never locks a super admin out, or anyone out of their own", () => {
    expect(loginLockedFor({ ...superAdmin, roles: ["broker"], onOwnerTeam: true })).toBe(false);
    expect(
      loginLockedFor({ ...otherStaff, isSelf: true, roles: ["admin"], onOwnerTeam: true })
    ).toBe(false);
  });
});

describe("crewJobsLockedFor", () => {
  /** Operations: CREW_JOBS, no user:set-role, team:manage or owner:members. */
  const ops = { maySetRoles: false, mayManageTeam: false, mayManageOwnerTeams: false };
  const admin = { maySetRoles: true, mayManageTeam: false, mayManageOwnerTeams: true };
  const on = (roles: Role[], o: { isSelf?: boolean; onOwnerTeam?: boolean } = {}) => ({
    roles,
    isSelf: o.isSelf ?? false,
    onOwnerTeam: o.onOwnerTeam ?? false,
  });

  it("leaves Operations a guest's, captain's or crew member's login", () => {
    for (const roles of [["customer"], ["captain"], ["crew"], ["captain", "crew"]] as Role[][]) {
      expect(crewJobsLockedFor({ ...ops, ...on(roles) }), roles.join()).toBe(false);
    }
  });

  it("locks Operations out of a staff or broker login, an owner's team's, and their own", () => {
    for (const roles of [
      ["admin", "superadmin"],
      ["admin"],
      ["ops"],
      ["finance"],
      ["marketing"],
      ["broker"],
    ] as Role[][]) {
      expect(crewJobsLockedFor({ ...ops, ...on(roles) }), roles.join()).toBe(true);
    }
    expect(crewJobsLockedFor({ ...ops, ...on(["crew"], { onOwnerTeam: true }) })).toBe(true);
    // Their own login: giving themselves a role is changing their own roles.
    expect(crewJobsLockedFor({ ...ops, ...on(["ops"], { isSelf: true }) })).toBe(true);
  });

  it("never locks an admin or a super admin (user:set-role), on any login, as before", () => {
    for (const roles of [["admin", "superadmin"], ["broker"], ["customer"]] as Role[][]) {
      expect(crewJobsLockedFor({ ...admin, ...on(roles, { onOwnerTeam: true }) })).toBe(false);
      expect(crewJobsLockedFor({ ...admin, ...on(roles, { isSelf: true }) })).toBe(false);
    }
  });
});

describe("emailWouldChange", () => {
  it("is a new address, compared as the save stores it", () => {
    expect(emailWouldChange("maria@old.com", "maria@new.com")).toBe(true);
    expect(emailWouldChange("maria@old.com", " MARIA@old.com ")).toBe(false);
    expect(emailWouldChange("maria@old.com", undefined)).toBe(false);
  });
});
