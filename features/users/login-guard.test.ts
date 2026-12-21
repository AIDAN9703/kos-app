import { describe, expect, it } from "vitest";
import { emailWouldChange, loginLockedFor } from "./login-guard";

/**
 * Who may change someone's login (staff roles spec, money 3): someone
 * else's staff or broker login is a super admin's (team:manage), so a new
 * email and a password link can't take over a founder's account; an owner's
 * team's logins need owner:members (admins and super admins, as today), so
 * staff without it can't take over an owner's portal and its money.
 */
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

describe("emailWouldChange", () => {
  it("is a new address, compared as the save stores it", () => {
    expect(emailWouldChange("maria@old.com", "maria@new.com")).toBe(true);
    expect(emailWouldChange("maria@old.com", " MARIA@old.com ")).toBe(false);
    expect(emailWouldChange("maria@old.com", undefined)).toBe(false);
  });
});
