import { describe, expect, it } from "vitest";
import {
  ASSIGNABLE_ROLE_LABELS,
  ASSIGNABLE_ROLES,
  CREW_JOBS,
  departmentClash,
  departmentLabel,
  isTeamLogin,
  roleChangeNeeds,
  rolesForTeamAccess,
  TEAM_ACCESS,
  teamAccessOf,
} from "./user-roles.constants";
import { rolesCan } from "@/shared/lib/auth/permissions";

describe("isTeamLogin", () => {
  it("is a login with admin, super admin, a department role or broker", () => {
    expect(isTeamLogin(["admin", "superadmin"])).toBe(true);
    expect(isTeamLogin(["broker"])).toBe(true);
    expect(isTeamLogin(["ops"])).toBe(true);
    expect(isTeamLogin(["finance"])).toBe(true);
    expect(isTeamLogin(["marketing"])).toBe(true);
    expect(isTeamLogin(["ops", "captain"])).toBe(true);
    expect(isTeamLogin(["captain", "crew"])).toBe(false);
    expect(isTeamLogin(["customer"])).toBe(false);
  });
});

describe("the roles a super admin assigns", () => {
  it("lists the team's roles, then Broker, each with a label", () => {
    expect(ASSIGNABLE_ROLES).toEqual([
      "admin",
      "superadmin",
      "ops",
      "finance",
      "marketing",
      "broker",
    ]);
    expect(ASSIGNABLE_ROLES.map((r) => ASSIGNABLE_ROLE_LABELS[r].label)).toEqual([
      "Admin",
      "Super admin",
      "Operations",
      "Finance",
      "Marketing",
      "Broker",
    ]);
  });

  it("names a login's department role", () => {
    expect(departmentLabel(["ops"])).toBe("Operations");
    expect(departmentLabel(["finance", "captain"])).toBe("Finance");
    expect(departmentLabel(["marketing"])).toBe("Marketing");
    expect(departmentLabel(["admin", "superadmin"])).toBeNull();
    expect(departmentLabel(["customer"])).toBeNull();
  });
});

describe("departmentClash", () => {
  it("lets a department role stand alone", () => {
    expect(departmentClash([])).toBe(false);
    expect(departmentClash(["ops"])).toBe(false);
    expect(departmentClash(["finance"])).toBe(false);
    expect(departmentClash(["marketing"])).toBe(false);
    expect(departmentClash(["admin", "superadmin"])).toBe(false);
    expect(departmentClash(["broker"])).toBe(false);
  });

  it("refuses two department roles, or one with Admin, Super admin or Broker", () => {
    for (const roles of [
      ["ops", "finance"],
      ["finance", "marketing"],
      ["ops", "finance", "marketing"],
      ["ops", "admin"],
      ["finance", "admin", "superadmin"],
      ["marketing", "superadmin"],
      ["ops", "broker"],
    ] as const) {
      expect(departmentClash([...roles]), roles.join("+")).toBe(true);
    }
  });
});

describe("roleChangeNeeds", () => {
  it("asks CREW_JOBS when only captain or crew is given or taken away", () => {
    expect(roleChangeNeeds(["customer"], ["captain"])).toBe(CREW_JOBS);
    expect(roleChangeNeeds(["captain"], ["customer"])).toBe(CREW_JOBS);
    expect(roleChangeNeeds(["admin"], ["admin", "crew"])).toBe(CREW_JOBS);
    expect(roleChangeNeeds(["ops", "captain"], ["ops"])).toBe(CREW_JOBS);
  });

  it("asks user:set-role for any other role, alone or beside a job", () => {
    expect(roleChangeNeeds(["customer"], ["admin"])).toEqual({ user: ["set-role"] });
    expect(roleChangeNeeds(["customer"], ["ops"])).toEqual({ user: ["set-role"] });
    expect(roleChangeNeeds(["broker"], ["customer"])).toEqual({ user: ["set-role"] });
    expect(roleChangeNeeds(["customer"], ["captain", "finance"])).toEqual({ user: ["set-role"] });
  });

  it("asks CREW_JOBS for a save that changed nothing, except a broker's, which remakes their record", () => {
    expect(roleChangeNeeds([], [])).toBe(CREW_JOBS);
    expect(roleChangeNeeds(["customer"], ["customer"])).toBe(CREW_JOBS);
    expect(roleChangeNeeds(["captain"], ["captain"])).toBe(CREW_JOBS);
    expect(roleChangeNeeds(["admin", "superadmin"], ["superadmin", "admin"])).toBe(CREW_JOBS);
    expect(roleChangeNeeds(["broker"], ["broker"])).toEqual({ user: ["set-role"] });
    expect(roleChangeNeeds(["broker", "captain"], ["broker", "captain"])).toEqual({
      user: ["set-role"],
    });
  });

  it("is held by admins, super admins and Operations, never by Finance, Marketing or a broker", () => {
    expect(rolesCan(["admin"], CREW_JOBS)).toBe(true);
    expect(rolesCan(["admin", "superadmin"], CREW_JOBS)).toBe(true);
    expect(rolesCan(["ops"], CREW_JOBS)).toBe(true);
    for (const role of ["finance", "marketing", "broker", "captain", "customer"] as const) {
      expect(rolesCan([role], CREW_JOBS), role).toBe(false);
    }
  });
});

describe("a team login's one access level (Settings > Workspace members)", () => {
  it("offers five levels, most access first", () => {
    expect(TEAM_ACCESS).toEqual(["superadmin", "admin", "ops", "finance", "marketing"]);
  });

  it("saves Super admin as admin and superadmin, as every super admin login holds today", () => {
    expect(rolesForTeamAccess("superadmin")).toEqual(["admin", "superadmin"]);
    for (const access of ["admin", "ops", "finance", "marketing"] as const) {
      expect(rolesForTeamAccess(access), access).toEqual([access]);
    }
  });

  it("reads a login's level back from its roles, the highest when it holds more than one", () => {
    expect(teamAccessOf(["admin", "superadmin"])).toBe("superadmin");
    // An older super admin login with only the one role.
    expect(teamAccessOf(["superadmin"])).toBe("superadmin");
    expect(teamAccessOf(["admin"])).toBe("admin");
    expect(teamAccessOf(["admin", "broker"])).toBe("admin");
    expect(teamAccessOf(["ops", "captain"])).toBe("ops");
    expect(teamAccessOf(["finance"])).toBe("finance");
    expect(teamAccessOf(["marketing"])).toBe("marketing");
  });

  it("is null for a login off the team", () => {
    for (const roles of [["customer"], ["broker"], ["captain", "crew"], []] as const) {
      expect(teamAccessOf([...roles]), roles.join(",")).toBeNull();
    }
  });

  it("round-trips every level", () => {
    for (const access of TEAM_ACCESS) {
      expect(teamAccessOf(rolesForTeamAccess(access)), access).toBe(access);
    }
  });
});
