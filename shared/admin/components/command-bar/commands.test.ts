import { describe, expect, it } from "vitest";
import { rolesCan, type Role } from "@/shared/lib/auth/permissions";
import type { MayDo } from "@/shared/lib/constants/navigation-data";
import { searchScopesFor } from "@/features/admin/search-access";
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
    "Marketing",
    "Messages",
    "Settings",
    "Workspace members (typed)",
    "Add-ons (typed)",
    "Regions (typed)",
    "Automations (typed)",
    "Automated emails (typed)",
    "Business rules (typed)",
    "Calendar (typed)",
    "Idea Studio (typed)",
    "Campaigns (typed)",
    "Offers (typed)",
    "Mailing list (typed)",
    "Blog (typed)",
    "KOS Agent",
  ];
  const MARKETING_PAGES = [
    "Marketing",
    "Calendar (typed)",
    "Idea Studio (typed)",
    "Campaigns (typed)",
    "Offers (typed)",
    "Mailing list (typed)",
    "Blog (typed)",
  ];

  it("lists every page and asks KOS for admins and super admins, as today", () => {
    for (const roles of [["admin"], ["admin", "superadmin"], ["superadmin"]] as Role[][]) {
      expect(pagesOf(...roles), roles.join(",")).toEqual(EVERY_PAGE);
      expect(asksKos(mayFor(...roles)), roles.join(",")).toBe(true);
    }
  });

  it("lists Operations' pages: no Marketing, Campaigns, Mailing list, Blog or KOS Agent, and no Ask KOS", () => {
    expect(pagesOf("ops")).toEqual(
      EVERY_PAGE.filter((p) => ![...MARKETING_PAGES, "KOS Agent"].includes(p))
    );
    expect(asksKos(mayFor("ops"))).toBe(false);
  });

  it("lists Finance's reading pages and the KOS Agent, which reads money", () => {
    expect(pagesOf("finance")).toEqual([
      "Dashboard",
      "Trips",
      "Calendar",
      "Directory",
      "Money",
      "Messages",
      "Settings",
      "Workspace members (typed)",
      "Regions (typed)",
      "Automations (typed)",
      "Automated emails (typed)",
      "Business rules (typed)",
      "KOS Agent",
    ]);
    expect(asksKos(mayFor("finance"))).toBe(true);
  });

  it("lists the Marketing pill for Marketing, its sections when typed, and no Ask KOS", () => {
    expect(pagesOf("marketing")).toEqual(MARKETING_PAGES);
    expect(asksKos(mayFor("marketing"))).toBe(false);
  });

  it("says Marketing where its sections were Settings', and finds them by the word", () => {
    const rows = adminCommandPagesFor(mayFor("admin"));
    for (const label of ["Idea Studio", "Campaigns", "Offers", "Mailing list", "Blog"]) {
      const row = rows.find((r) => r.label === label);
      expect(row?.hint, label).toBe("Marketing");
      expect(row?.href, label).toMatch(/^\/admin\/marketing\//);
      expect(row?.keywords?.split(" "), label).toContain("marketing");
    }
    const found = matchCommands("marketing", rows).map((r) => r.label);
    expect(found[0]).toBe("Marketing");
    expect(found).toEqual(
      expect.arrayContaining(["Idea Studio", "Campaigns", "Offers", "Mailing list", "Blog"])
    );
  });

  it("sends the Marketing row where the pill goes for the viewer: their first section", () => {
    const marketingRow = (may: MayDo) =>
      adminCommandPagesFor(may).find((r) => r.label === "Marketing")?.href;
    expect(marketingRow(mayFor("marketing"))).toBe("/admin/marketing/calendar");
    expect(marketingRow(mayFor("admin"))).toBe("/admin/marketing/calendar");
    // A role that edits posts but doesn't send campaigns would land on Blog.
    const blogOnly: MayDo = (request) =>
      Object.keys(request).length === 1 && ("portal" in request || "blog" in request);
    expect(marketingRow(blogOnly)).toBe("/admin/marketing/blog");
  });

  it("finds Workspace members by its name, by its old name Team, and by staff", () => {
    const rows = adminCommandPagesFor(mayFor("admin"));
    for (const typed of ["workspace", "members", "team", "staff"]) {
      const found = matchCommands(typed, rows);
      expect(
        found.map((r) => r.label),
        typed
      ).toContain("Workspace members");
      const row = found.find((r) => r.label === "Workspace members");
      expect(row?.href, typed).toBe("/admin/settings/members");
      expect(row?.hint, typed).toBe("Settings");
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
