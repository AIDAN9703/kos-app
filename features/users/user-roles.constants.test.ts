import { describe, expect, it } from "vitest";
import { isTeamLogin, toggleAssignableRole } from "./user-roles.constants";

describe("toggleAssignableRole", () => {
  it("ticks Admin with Super admin, since a super admin is an admin too", () => {
    expect(toggleAssignableRole([], "superadmin")).toEqual(["admin", "superadmin"]);
    expect(toggleAssignableRole(["admin"], "superadmin")).toEqual(["admin", "superadmin"]);
  });

  it("unticks Super admin with Admin, and leaves Admin when only Super admin goes", () => {
    expect(toggleAssignableRole(["admin", "superadmin"], "admin")).toEqual([]);
    expect(toggleAssignableRole(["admin", "superadmin"], "superadmin")).toEqual(["admin"]);
  });

  it("never leaves Admin and Broker ticked together, as the server refuses that", () => {
    expect(toggleAssignableRole(["admin", "superadmin"], "broker")).toEqual(["broker"]);
    expect(toggleAssignableRole(["broker"], "admin")).toEqual(["admin"]);
    expect(toggleAssignableRole(["broker"], "superadmin")).toEqual(["admin", "superadmin"]);
    expect(toggleAssignableRole(["broker"], "broker")).toEqual([]);
  });
});

describe("isTeamLogin", () => {
  it("is a login with admin, super admin or broker", () => {
    expect(isTeamLogin(["admin", "superadmin"])).toBe(true);
    expect(isTeamLogin(["broker"])).toBe(true);
    expect(isTeamLogin(["captain", "crew"])).toBe(false);
    expect(isTeamLogin(["customer"])).toBe(false);
  });
});
