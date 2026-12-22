import { describe, expect, it } from "vitest";
import { TEAM_ACCESS } from "@/features/users/user-roles.constants";
import type { Role } from "@/shared/lib/auth/permissions";
import {
  isBareInvite,
  joinedTeam,
  LEVEL_CARD_ORDER,
  mayWithdrawInvite,
  sortTeam,
  TEAM_REFUSALS,
  teamGrantRefusal,
  teamStatus,
  type TeamRoleChange,
} from "./team";

/**
 * Settings > Workspace members' rules: where a login stands, the list's
 * order, who can be given a level, and which invites can be withdrawn.
 * What each level can and can't do is access-levels.test.ts.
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

describe("LEVEL_CARD_ORDER (Invite member's and Add to workspace's cards)", () => {
  it("offers every level once, Super admin last, while the panel keeps most access first", () => {
    expect([...LEVEL_CARD_ORDER].sort()).toEqual([...TEAM_ACCESS].sort());
    expect(new Set(LEVEL_CARD_ORDER).size).toBe(TEAM_ACCESS.length);
    expect(LEVEL_CARD_ORDER).toEqual(["admin", "ops", "finance", "marketing", "superadmin"]);
    expect(TEAM_ACCESS[0]).toBe("superadmin");
  });
});

describe("teamGrantRefusal", () => {
  it("lets a guest, captain or crew login be given a level", () => {
    for (const roles of [["customer"], ["captain"], ["captain", "crew"]] as Role[][]) {
      expect(teamGrantRefusal({ roles, deactivated: false }), roles.join()).toBeNull();
    }
  });

  it("refuses a login already a workspace member, a broker's, and a deactivated one", () => {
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

describe("TEAM_REFUSALS", () => {
  it("says workspace member, the page's own words, never the team", () => {
    expect(TEAM_REFUSALS.alreadyOnTeam).toBe("They're already a workspace member.");
    expect(TEAM_REFUSALS.notOnTeam).toBe("They're not a workspace member.");
    expect(TEAM_REFUSALS.teamBroker).toBe(
      "They're a workspace member. A login is a workspace member or a broker, not both: take their access away in Settings > Workspace members first."
    );
    for (const [key, words] of Object.entries(TEAM_REFUSALS)) {
      expect(words, key).not.toMatch(/\bteam\b/i);
    }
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
