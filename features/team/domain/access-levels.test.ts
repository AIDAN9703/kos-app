import { defaultStatements } from "better-auth/plugins/admin/access";
import { describe, expect, it } from "vitest";
import { rolesForTeamAccess, TEAM_ACCESS } from "@/features/users/user-roles.constants";
import { rolesCan, statement, type PermissionRequest } from "@/shared/lib/auth/permissions";
import { marketingSectionsFor } from "@/shared/lib/constants/navigation-data";
import { levelPasses, NOTHING_OFF_LIMITS, TEAM_ACCESS_LISTS } from "./access-levels";

/**
 * The Can and Can't lists under each level's badge (Settings > Workspace
 * members): every line's proof is run against the real rules for its
 * level, so a permission change that makes a line untrue fails here.
 */

describe("TEAM_ACCESS_LISTS", () => {
  for (const access of TEAM_ACCESS) {
    const { can, cant } = TEAM_ACCESS_LISTS[access];

    it(`${access}: every Can line holds`, () => {
      for (const line of can) {
        expect(line.check.length, line.words).toBeGreaterThan(0);
        for (const proof of line.check) {
          expect(levelPasses(access, proof), `${line.words}: ${JSON.stringify(proof)}`).toBe(true);
        }
      }
    });

    it(`${access}: no Can't line holds, in any part`, () => {
      for (const line of cant) {
        expect(line.check.length, line.words).toBeGreaterThan(0);
        for (const proof of line.check) {
          expect(levelPasses(access, proof), `${line.words}: ${JSON.stringify(proof)}`).toBe(false);
        }
      }
    });

    it(`${access}: 3 to 5 short lines a side`, () => {
      expect(can.length).toBeGreaterThanOrEqual(3);
      expect(can.length).toBeLessThanOrEqual(5);
      if (access !== "superadmin") {
        expect(cant.length).toBeGreaterThanOrEqual(3);
        expect(cant.length).toBeLessThanOrEqual(5);
      }
      for (const { words } of [...can, ...cant]) {
        expect(words.length, words).toBeLessThanOrEqual(40);
        expect(words, words).not.toMatch(/\.$/);
      }
      // Each line said once on a side.
      expect(new Set(can.map((l) => l.words)).size).toBe(can.length);
      expect(new Set(cant.map((l) => l.words)).size).toBe(cant.length);
    });
  }

  it("leaves only Super admin's Can't side empty, and that is true: they hold every action", () => {
    for (const access of TEAM_ACCESS) {
      expect(TEAM_ACCESS_LISTS[access].cant.length === 0, access).toBe(access === "superadmin");
    }
    expect(NOTHING_OFF_LIMITS).toBe("Nothing");
    const held = rolesForTeamAccess("superadmin");
    // Every KOS statement. Better Auth's own user and session statements are its admin
    // endpoints, closed to the browser (auth.test.ts); what of them an admin holds is
    // "Everything an admin can", proved above.
    for (const [resource, actions] of Object.entries(statement)) {
      if (resource in defaultStatements) continue;
      for (const action of actions) {
        expect(
          rolesCan(held, { [resource]: [action] } as PermissionRequest),
          `${resource}:${action}`
        ).toBe(true);
      }
    }
  });

  it("would catch a wrong line: a proof the level fails reads false", () => {
    expect(levelPasses("ops", { may: { trip: ["view-economics"] } })).toBe(false);
    expect(levelPasses("finance", { page: "boats" })).toBe(false);
    expect(levelPasses("marketing", { page: "campaigns" })).toBe(true);
    // A page opens on any one of its list: Operations open Money on To collect alone.
    expect(levelPasses("ops", { page: "money" })).toBe(true);
  });

  it("keeps the lines people look for first", () => {
    const words = (access: (typeof TEAM_ACCESS)[number], side: "can" | "cant") =>
      TEAM_ACCESS_LISTS[access][side].map((l) => l.words);
    expect(words("superadmin", "can")[0]).toBe("Everything an admin can");
    expect(words("admin", "can")).toContain("Campaigns, mailing list and blog");
    expect(words("admin", "cant")).toContain("Invite or change members");
    expect(words("ops", "can")).toContain("What guests pay and owe");
    expect(words("ops", "cant")).toContain("KOS's cut or owner pay");
    expect(words("finance", "can")).toContain("The accountant's CSV");
    expect(words("finance", "cant")).toContain("Enter company income or overhead");
    // The Marketing pill's sections, by the names its rail shows.
    expect(words("marketing", "can")).toEqual(
      marketingSectionsFor(() => true).map((section) => section.label)
    );
    expect(words("marketing", "can")).toEqual(["Campaigns", "Mailing list", "Blog"]);
  });

  it("names what's off limits for a level without overstating it", () => {
    const line = (access: (typeof TEAM_ACCESS)[number], words: string) => {
      const found = TEAM_ACCESS_LISTS[access].cant.find((l) => l.words === words);
      expect(found, `${access}: ${words}`).toBeDefined();
      return found!;
    };
    // Marketing work on the Mailing list, which names its contacts, so their Can't says
    // the Directory, not "people".
    expect(levelPasses("marketing", { page: "mailingList" })).toBe(true);
    expect(line("marketing", "Trips, boats or the Directory").check).toContainEqual({
      page: "people",
    });
    // Admins and Operations change add-ons, a Settings section, so their Can't names
    // the settings they can't change rather than "settings".
    for (const access of ["admin", "ops"] as const) {
      expect(levelPasses(access, { page: "addOns" }), access).toBe(true);
      expect(line(access, "Change business rules or regions").check).toEqual([
        { may: { settings: ["edit"] } },
      ]);
    }
    // Marketing open no Settings section at all, Add-ons included.
    expect(line("marketing", "Settings").check).toContainEqual({ page: "addOns" });
  });
});
