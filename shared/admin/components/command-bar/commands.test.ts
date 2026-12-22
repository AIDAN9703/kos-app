import { describe, expect, it } from "vitest";
import { rolesCan, type Role } from "@/shared/lib/auth/permissions";
import type { MayDo } from "@/shared/lib/constants/navigation-data";
import { searchScopesFor } from "@/features/admin/search-access";
import { teamAccessPages } from "@/features/team/domain/team";
import { rolesForTeamAccess, TEAM_ACCESS } from "@/features/users/user-roles.constants";
import { adminCommandPagesFor, asksKos, matchCommands, searchWords } from "./commands";

const mayFor =
  (...roles: Role[]): MayDo =>
  (request) =>
    rolesCan(roles, request);

/** The bar's pages for a role: [label, listed before anything is typed]. */
const pagesOf = (...roles: Role[]) =>
  adminCommandPagesFor(mayFor(...roles)).map((p) => `${p.label}${p.always ? "" : " (typed)"}`);

const items = [
  { label: "Today", keywords: "dashboard home" },
  { label: "Trips", keywords: "leads inquiries bookings" },
  { label: "New trip or lead", keywords: "booking quote inquiry" },
  { label: "New boat", keywords: "yacht listing" },
  { label: "People", keywords: "customers owners" },
];

describe("matchCommands", () => {
  it("keeps everything for an empty query", () => {
    expect(matchCommands("  ", items)).toEqual(items);
  });

  it("finds by the start of any word of the label or keywords", () => {
    expect(matchCommands("lead", items).map((i) => i.label)).toEqual(["Trips", "New trip or lead"]);
    expect(matchCommands("cust", items).map((i) => i.label)).toEqual(["People"]);
    expect(matchCommands("ead", items)).toEqual([]);
  });

  it("needs every word, and lists labels that start with the query first", () => {
    expect(matchCommands("new tr", items).map((i) => i.label)).toEqual(["New trip or lead"]);
    expect(matchCommands("trip", items).map((i) => i.label)).toEqual(["Trips", "New trip or lead"]);
    expect(matchCommands("book", items).map((i) => i.label)).toEqual(["Trips", "New trip or lead"]);
  });
});

describe("the admin bar's pages and Ask KOS follow the viewer's role", () => {
  const EVERY_PAGE = [
    "Dashboard",
    "Trips",
    "Calendar",
    "Boats",
    "Directory",
    "Money",
    "Messages",
    "Settings",
    "Team (typed)",
    "Add-ons (typed)",
    "Regions (typed)",
    "Automations (typed)",
    "Campaigns (typed)",
    "Mailing list (typed)",
    "Blog (typed)",
    "Business rules (typed)",
    "Assistant",
  ];

  it("lists every page and asks KOS for admins and super admins, as today", () => {
    for (const roles of [["admin"], ["admin", "superadmin"], ["superadmin"]] as Role[][]) {
      expect(pagesOf(...roles), roles.join(",")).toEqual(EVERY_PAGE);
      expect(asksKos(mayFor(...roles)), roles.join(",")).toBe(true);
    }
  });

  it("lists Operations' pages: no Campaigns, Mailing list, Blog or Assistant, and no Ask KOS", () => {
    expect(pagesOf("ops")).toEqual(
      EVERY_PAGE.filter(
        (p) =>
          !["Campaigns (typed)", "Mailing list (typed)", "Blog (typed)", "Assistant"].includes(p)
      )
    );
    expect(asksKos(mayFor("ops"))).toBe(false);
  });

  it("lists Finance's reading pages and the Assistant, which reads money", () => {
    expect(pagesOf("finance")).toEqual([
      "Dashboard",
      "Trips",
      "Calendar",
      "Directory",
      "Money",
      "Messages",
      "Settings",
      "Team (typed)",
      "Regions (typed)",
      "Automations (typed)",
      "Business rules (typed)",
      "Assistant",
    ]);
    expect(asksKos(mayFor("finance"))).toBe(true);
  });

  it("lists Campaigns, Mailing list and Blog up front for Marketing, with no Ask KOS", () => {
    expect(pagesOf("marketing")).toEqual(["Campaigns", "Mailing list", "Blog"]);
    expect(asksKos(mayFor("marketing"))).toBe(false);
  });

  it("opens what Settings > Team's level cards say each level opens", () => {
    for (const access of TEAM_ACCESS) {
      const rows = adminCommandPagesFor(mayFor(...rolesForTeamAccess(access)));
      const { pages, sections } = teamAccessPages(access);
      expect(pages, access).toEqual(
        rows.filter((r) => r.hint !== "Settings" && r.label !== "Settings").map((r) => r.label)
      );
      expect([...sections].sort(), access).toEqual(
        rows
          .filter((r) => r.hint === "Settings")
          .map((r) => r.label)
          .sort()
      );
    }
  });

  it("lists nothing for a login outside the staff portal", () => {
    for (const role of ["broker", "captain", "crew", "customer"] as Role[]) {
      expect(pagesOf(role), role).toEqual([]);
      expect(asksKos(mayFor(role)), role).toBe(false);
    }
  });
});

describe("searchWords", () => {
  const wordsOf = (...roles: Role[]) => searchWords(searchScopesFor(mayFor(...roles)));

  it("says what admins, super admins and Operations find, as the bar always has", () => {
    for (const roles of [["admin"], ["admin", "superadmin"], ["ops"]] as Role[][]) {
      expect(wordsOf(...roles), roles.join()).toEqual({
        placeholder: "Search trips, people, boats",
        find: "find a trip, lead, person, owner or boat (or a trip by an amount)",
      });
    }
  });

  it("never promises Finance boats it can't search", () => {
    expect(wordsOf("finance")).toEqual({
      placeholder: "Search trips and people",
      find: "find a trip, lead, person or owner (or a trip by an amount)",
    });
  });

  it("is null for a role that finds nothing (Marketing: pages only)", () => {
    expect(wordsOf("marketing")).toBeNull();
    expect(searchWords([])).toBeNull();
  });

  it("names only the kinds given, with the amount only beside trips", () => {
    expect(searchWords(["boats"])).toEqual({ placeholder: "Search boats", find: "find a boat" });
    expect(searchWords(["owners"])).toEqual({
      placeholder: "Search people",
      find: "find an owner",
    });
    expect(searchWords(["leads", "boats"])).toEqual({
      placeholder: "Search trips and boats",
      find: "find a lead or boat",
    });
  });
});
