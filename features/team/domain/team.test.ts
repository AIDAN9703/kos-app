import { describe, expect, it } from "vitest";
import type { Role } from "@/shared/lib/auth/permissions";
import {
  isBareInvite,
  joinedTeam,
  mayWithdrawInvite,
  sortTeam,
  TEAM_REFUSALS,
  teamAccessOpens,
  teamAccessPages,
  teamAccessWords,
  teamGrantRefusal,
  teamStatus,
  type TeamRoleChange,
} from "./team";

/**
 * Settings > Team's rules: where a login stands, the list's order, what each
 * level opens (worked out from the same access lists the top bar and the
 * command bar use; commands.test.ts checks they agree), who can be given a
 * level, and which invites can be withdrawn.
 */

const fresh = {
  providers: [] as string[],
  emailVerified: false,
  phoneVerified: false,
  firstSignedInAt: null,
  deactivated: false,
};

describe("teamStatus", () => {
  it("is Invited until the login first signs in, any way in", () => {
    expect(teamStatus(fresh)).toBe("invited");
    expect(teamStatus({ ...fresh, firstSignedInAt: new Date("2026-12-01") })).toBe("active");
    expect(teamStatus({ ...fresh, providers: ["credential"] })).toBe("active");
    expect(teamStatus({ ...fresh, providers: ["google"] })).toBe("active");
    expect(teamStatus({ ...fresh, emailVerified: true })).toBe("active");
  });

  it("is Deactivated whatever else is true", () => {
    expect(teamStatus({ ...fresh, deactivated: true })).toBe("deactivated");
    expect(teamStatus({ ...fresh, providers: ["credential"], deactivated: true })).toBe(
      "deactivated"
    );
  });
});

describe("sortTeam", () => {
  it("lists Deactivated last, then by level (Super admin first), then by name", () => {
    const people = [
      { name: "Wren", access: "marketing" as const, status: "active" as const },
      { name: "bo", access: "ops" as const, status: "invited" as const },
      { name: "Abe", access: "superadmin" as const, status: "deactivated" as const },
      { name: "Cy", access: "ops" as const, status: "active" as const },
      { name: "Dee", access: "admin" as const, status: "active" as const },
      { name: "Eli", access: "superadmin" as const, status: "active" as const },
    ];
    expect(sortTeam(people).map((p) => p.name)).toEqual(["Eli", "Dee", "bo", "Cy", "Wren", "Abe"]);
    // It sorts a copy.
    expect(people[0].name).toBe("Wren");
  });
});

describe("what each level opens", () => {
  // commands.test.ts checks these against the command bar's own list.
  it("says it in one line per level", () => {
    expect(teamAccessOpens("superadmin")).toBe("Opens every page.");
    expect(teamAccessOpens("admin")).toBe("Opens every page.");
    expect(teamAccessOpens("ops")).toBe(
      "Opens Dashboard, Trips, Calendar, Boats, Directory, Money and Messages. In Settings: Business rules, Team, Add-ons, Regions and Automations."
    );
    expect(teamAccessOpens("finance")).toBe(
      "Opens Dashboard, Trips, Calendar, Directory, Money, Messages and Assistant. In Settings: Business rules, Team, Regions and Automations."
    );
    expect(teamAccessOpens("marketing")).toBe("Opens Settings: Campaigns, Mailing list and Blog.");
  });

  it("names Messages and the Assistant only where the role opens them", () => {
    expect(teamAccessPages("ops").pages).toContain("Messages");
    expect(teamAccessPages("ops").pages).not.toContain("Assistant");
    expect(teamAccessPages("finance").pages).toEqual(expect.arrayContaining(["Assistant"]));
    expect(teamAccessPages("marketing").pages).toEqual([]);
  });
});

describe("teamGrantRefusal", () => {
  it("lets a guest, captain or crew login be given a level", () => {
    for (const roles of [["customer"], ["captain"], ["captain", "crew"]] as Role[][]) {
      expect(teamGrantRefusal({ roles, deactivated: false }), roles.join()).toBeNull();
    }
  });

  it("refuses a login already on the team, a broker's, and a deactivated one", () => {
    expect(teamGrantRefusal({ roles: ["ops"], deactivated: false })).toBe(
      TEAM_REFUSALS.alreadyOnTeam
    );
    expect(teamGrantRefusal({ roles: ["admin", "broker"], deactivated: false })).toBe(
      TEAM_REFUSALS.alreadyOnTeam
    );
    expect(teamGrantRefusal({ roles: ["broker"], deactivated: false })).toBe(TEAM_REFUSALS.broker);
    expect(teamGrantRefusal({ roles: ["customer"], deactivated: true })).toBe(
      TEAM_REFUSALS.deactivated
    );
  });
});

describe("mayWithdrawInvite", () => {
  const invite = {
    roles: ["ops"] as Role[],
    status: "invited" as const,
    hasGuestRecord: false,
    onOwnerTeam: false,
    noRecords: true,
    isSelf: false,
  };

  it("allows a login that is nothing but the invite", () => {
    expect(mayWithdrawInvite(invite)).toBe(true);
    expect(mayWithdrawInvite({ ...invite, roles: ["admin", "superadmin"] })).toBe(true);
  });

  it("refuses one with another role: a never-signed-in captain given Operations keeps their login", () => {
    for (const roles of [
      ["ops", "captain"],
      ["admin", "crew"],
      ["admin", "broker"],
    ] as Role[][]) {
      expect(mayWithdrawInvite({ ...invite, roles }), roles.join()).toBe(false);
    }
  });

  it("refuses a guest record, an owner's team, any history, a signed-in or deactivated login, and your own", () => {
    expect(mayWithdrawInvite({ ...invite, hasGuestRecord: true })).toBe(false);
    expect(mayWithdrawInvite({ ...invite, onOwnerTeam: true })).toBe(false);
    expect(mayWithdrawInvite({ ...invite, noRecords: false })).toBe(false);
    expect(mayWithdrawInvite({ ...invite, status: "active" })).toBe(false);
    expect(mayWithdrawInvite({ ...invite, status: "deactivated" })).toBe(false);
    expect(mayWithdrawInvite({ ...invite, isSelf: true })).toBe(false);
  });

  it("refuses a login off the team", () => {
    expect(mayWithdrawInvite({ ...invite, roles: ["customer"] })).toBe(false);
  });
});

describe("isBareInvite (Withdraw's check again, under the delete's lock)", () => {
  const bare = { ...fresh, roles: ["ops"] as Role[], hasGuestRecord: false };

  it("holds for a login that is its level and nothing else, never signed in", () => {
    expect(isBareInvite(bare)).toBe(true);
    expect(isBareInvite({ ...bare, roles: ["admin", "superadmin"] })).toBe(true);
    expect(isBareInvite({ ...bare, roles: ["customer", "finance"] })).toBe(true);
  });

  it("fails once they've signed in, any way in", () => {
    expect(isBareInvite({ ...bare, firstSignedInAt: new Date("2026-12-21") })).toBe(false);
    expect(isBareInvite({ ...bare, emailVerified: true })).toBe(false);
    expect(isBareInvite({ ...bare, phoneVerified: true })).toBe(false);
    expect(isBareInvite({ ...bare, providers: ["google"] })).toBe(false);
  });

  it("fails for another role, a login off the team, a guest record or a deactivated login", () => {
    for (const roles of [["ops", "captain"], ["admin", "broker"], ["customer"]] as Role[][]) {
      expect(isBareInvite({ ...bare, roles }), roles.join()).toBe(false);
    }
    expect(isBareInvite({ ...bare, hasGuestRecord: true })).toBe(false);
    expect(isBareInvite({ ...bare, deactivated: true })).toBe(false);
  });
});

describe("teamAccessWords", () => {
  it("says a team login's level and that it's the KOS team", () => {
    expect(teamAccessWords(["ops"])).toBe("Operations, KOS team");
    expect(teamAccessWords(["admin", "superadmin"])).toBe("Super admin, KOS team");
    expect(teamAccessWords(["finance", "captain"])).toBe("Finance, KOS team");
  });

  it("names Broker too on an older login that is both", () => {
    expect(teamAccessWords(["admin", "broker"])).toBe("Admin and Broker, KOS team");
    expect(teamAccessWords(["admin", "broker", "superadmin"])).toBe(
      "Super admin and Broker, KOS team"
    );
  });

  it("is null off the team", () => {
    expect(teamAccessWords(["broker"])).toBeNull();
    expect(teamAccessWords(["customer"])).toBeNull();
  });
});

describe("joinedTeam", () => {
  const change = (
    userId: string,
    at: string,
    before: string[],
    after: string[],
    by: string | null = "Rowan"
  ): TeamRoleChange => ({
    userId,
    at: new Date(at),
    by,
    before: { roles: before },
    after: { roles: after },
  });

  it("dates a member from the change that put them on the team, not from their login", () => {
    const joined = joinedTeam([
      change("a", "2026-12-10", ["customer"], ["customer", "ops"]),
      // A change of level isn't joining.
      change("a", "2026-12-12", ["ops"], ["admin"], "Sky"),
    ]);
    expect(joined.get("a")).toEqual({ at: new Date("2026-12-10"), by: "Rowan" });
  });

  it("takes the latest join for someone who left and came back", () => {
    const joined = joinedTeam([
      change("b", "2026-12-15", ["customer"], ["finance"], "Sky"),
      change("b", "2026-12-01", [], ["ops"]),
      change("b", "2026-12-05", ["ops"], ["customer"]),
    ]);
    expect(joined.get("b")).toEqual({ at: new Date("2026-12-15"), by: "Sky" });
  });

  it("skips a broker made one, changes with no roles, and logins with no join", () => {
    const joined = joinedTeam([
      change("c", "2026-12-01", ["customer"], ["broker"]),
      { userId: "d", at: new Date("2026-12-01"), by: null, before: null, after: { roles: "x" } },
    ]);
    expect(joined.size).toBe(0);
  });
});
