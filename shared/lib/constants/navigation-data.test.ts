import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMIN_BELL_ACCESS,
  ADMIN_MARKETING_AREA,
  ADMIN_MARKETING_HREF,
  ADMIN_MARKETING_SECTIONS,
  ADMIN_MEMBERS_HREF,
  ADMIN_MESSAGES_ACCESS,
  ADMIN_NAV_ITEMS,
  ADMIN_QUICK_ACTIONS,
  ADMIN_SETTINGS_AREA,
  ADMIN_SETTINGS_HREF,
  ADMIN_SETTINGS_TABS,
  AREA_LINKS,
  activeSectionHref,
  adminHomeFor,
  adminNavFor,
  areasFor,
  brokerNavItems,
  marketingHomeFor,
  marketingSectionsFor,
  mayAny,
  menuWithPlaces,
  navHrefFor,
  navigationData,
  portalsFor,
  profileAreasFor,
  quickActionsFor,
  sectionsFor,
  settingsHomeFor,
  settingsTabsFor,
  type AdminSection,
  type MayDo,
} from "./navigation-data";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { rolesCan, type Role } from "@/shared/lib/auth/permissions";
import { toSessionUser } from "@/shared/lib/auth/session-user";

/** What a login with these roles may do, as the admin layout asks (can() on the session). */
const mayFor =
  (...roles: Role[]): MayDo =>
  (request) =>
    rolesCan(roles, request);

/** Every login the admin's shell is built for, and some it never opens for. */
const VIEWERS: Record<string, Role[]> = {
  admin: ["admin"],
  "admin+superadmin": ["admin", "superadmin"],
  superadmin: ["superadmin"],
  "admin+broker": ["admin", "broker"],
  ops: ["ops"],
  finance: ["finance"],
  marketing: ["marketing"],
  broker: ["broker"],
  captain: ["captain"],
  customer: ["customer"],
};

const labels = (items: { label: string }[]) => items.map((i) => i.label);
const ADMIN_LIKE = ["admin", "admin+superadmin", "superadmin", "admin+broker"];

describe("brokerNavItems", () => {
  it("shows Clients only to a broker who adds clients", () => {
    expect(brokerNavItems(true).map((p) => p.label)).toEqual([
      "Trips",
      "Clients",
      "Calendar",
      "Earnings",
    ]);
    expect(brokerNavItems(false).map((p) => p.label)).toEqual(["Trips", "Calendar", "Earnings"]);
  });
});

describe("areasFor", () => {
  const everything = {
    isStaff: true,
    isBroker: true,
    isOwner: true,
    isCaptain: true,
    isCrew: true,
  };
  const nothing = {
    isStaff: false,
    isBroker: false,
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };

  it("lists the portals in the switcher's order, then the captain dashboard", () => {
    expect(portalsFor(everything)).toEqual(["admin", "broker", "owner"]);
    expect(areasFor(everything).map((key) => AREA_LINKS[key].label)).toEqual([
      "Admin",
      "Broker portal",
      "Owner portal",
      "Captain dashboard",
    ]);
    expect(areasFor({ ...nothing, isOwner: true, isCaptain: true })).toEqual(["owner", "captain"]);
  });

  it("lists the crew page for crew who aren't captains, after their portals", () => {
    expect(areasFor({ ...nothing, isCrew: true }).map((key) => AREA_LINKS[key])).toEqual([
      expect.objectContaining({ label: "Crew trips", href: "/profile/crew" }),
    ]);
    expect(areasFor({ ...nothing, isBroker: true, isCrew: true })).toEqual(["broker", "crew"]);
    // A captain's dashboard already lists the trips they're crew on.
    expect(areasFor({ ...nothing, isCaptain: true, isCrew: true })).toEqual(["captain"]);
    expect(profileAreasFor({ isCaptain: false, isCrew: true })).toEqual(["crew"]);
    expect(profileAreasFor({ isCaptain: true, isCrew: false })).toEqual(["captain"]);
  });

  it("offers the admin portal to staff (portal:admin), as a real sign-in builds them", () => {
    const row = { id: "u1", email: "someone@example.com", name: "Someone", emailVerified: true };
    const portalsOf = (role: string) => portalsFor(toSessionUser({ ...row, role }, false));
    expect(portalsOf("admin")).toEqual(["admin"]);
    expect(portalsOf("admin,superadmin")).toEqual(["admin"]);
    expect(portalsOf("broker")).toEqual(["broker"]);
    expect(portalsOf("captain,crew")).toEqual([]);
  });

  it("lists nothing for guests", () => {
    expect(areasFor(nothing)).toEqual([]);
    expect(profileAreasFor(nothing)).toEqual([]);
  });
});

describe("the admin shell follows the viewer's permissions", () => {
  const ALL_PILLS = ["Dashboard", "Trips", "Calendar", "Boats", "Directory", "Money", "Marketing"];
  const DAILY_PILLS = ALL_PILLS.filter((pill) => pill !== "Marketing");
  // The rail's order, one list.
  const ALL_TABS = [
    "Business rules",
    "Workspace members",
    "Add-ons",
    "Regions",
    "Automations",
    "Automated emails",
  ];
  const ALL_MARKETING = ["Calendar", "Idea Studio", "Campaigns", "Offers", "Mailing list", "Blog"];
  const ALL_NEW = ["New trip or lead", "New boat", "New owner", "New person"];

  it("gives admins and super admins every pill, section and + item, as today", () => {
    expect(labels(ADMIN_NAV_ITEMS)).toEqual(ALL_PILLS);
    expect(labels(ADMIN_SETTINGS_TABS)).toEqual(ALL_TABS);
    expect(labels(ADMIN_MARKETING_SECTIONS)).toEqual(ALL_MARKETING);
    expect(labels(ADMIN_QUICK_ACTIONS)).toEqual(ALL_NEW);
    for (const name of ADMIN_LIKE) {
      const may = mayFor(...VIEWERS[name]);
      expect(labels(adminNavFor(may)), name).toEqual(ALL_PILLS);
      expect(labels(settingsTabsFor(may)), name).toEqual(ALL_TABS);
      expect(labels(marketingSectionsFor(may)), name).toEqual(ALL_MARKETING);
      expect(labels(quickActionsFor(may)), name).toEqual(ALL_NEW);
      expect(settingsHomeFor(may), name).toBe("/admin/settings");
      expect(marketingHomeFor(may), name).toBe("/admin/marketing/calendar");
      expect(adminHomeFor(may), name).toEqual({ href: "/admin", label: "Dashboard" });
      expect(mayAny(may, ADMIN_BELL_ACCESS), name).toBe(true);
      expect(mayAny(may, ADMIN_MESSAGES_ACCESS), name).toBe(true);
    }
  });

  it("gives Operations the day's work: every daily pill, the working sections and every + item", () => {
    const may = mayFor("ops");
    expect(labels(adminNavFor(may))).toEqual(DAILY_PILLS);
    expect(labels(settingsTabsFor(may))).toEqual(ALL_TABS);
    expect(marketingSectionsFor(may)).toEqual([]);
    expect(marketingHomeFor(may)).toBeNull();
    expect(labels(quickActionsFor(may))).toEqual(ALL_NEW);
    expect(settingsHomeFor(may)).toBe("/admin/settings");
    expect(adminHomeFor(may)?.href).toBe("/admin");
    expect(mayAny(may, ADMIN_BELL_ACCESS)).toBe(true);
    expect(mayAny(may, ADMIN_MESSAGES_ACCESS)).toBe(true);
  });

  it("gives Finance the reading pills, no Boats, and nothing to start", () => {
    const may = mayFor("finance");
    expect(labels(adminNavFor(may))).toEqual([
      "Dashboard",
      "Trips",
      "Calendar",
      "Directory",
      "Money",
    ]);
    expect(labels(settingsTabsFor(may))).toEqual([
      "Business rules",
      "Workspace members",
      "Regions",
      "Automations",
      "Automated emails",
    ]);
    expect(marketingSectionsFor(may)).toEqual([]);
    expect(settingsHomeFor(may)).toBe("/admin/settings");
    expect(quickActionsFor(may)).toEqual([]);
    expect(adminHomeFor(may)?.href).toBe("/admin");
    expect(mayAny(may, ADMIN_BELL_ACCESS)).toBe(true);
    expect(mayAny(may, ADMIN_MESSAGES_ACCESS)).toBe(true);
  });

  it("gives Marketing the Marketing pill alone, on its Calendar: no gear, no bell and no Messages", () => {
    const may = mayFor("marketing");
    expect(adminNavFor(may)).toEqual([
      expect.objectContaining({ label: "Marketing", href: "/admin/marketing/calendar" }),
    ]);
    expect(labels(marketingSectionsFor(may))).toEqual(ALL_MARKETING);
    expect(settingsTabsFor(may)).toEqual([]);
    expect(settingsHomeFor(may)).toBeNull();
    expect(quickActionsFor(may)).toEqual([]);
    expect(adminHomeFor(may)).toEqual({ href: "/admin/marketing/calendar", label: "Marketing" });
    expect(mayAny(may, ADMIN_BELL_ACCESS)).toBe(false);
    expect(mayAny(may, ADMIN_MESSAGES_ACCESS)).toBe(false);
  });

  it("offers nothing of the admin's to a broker, captain or guest", () => {
    for (const name of ["broker", "captain", "customer"]) {
      const may = mayFor(...VIEWERS[name]);
      expect(adminNavFor(may), name).toEqual([]);
      expect(settingsTabsFor(may), name).toEqual([]);
      expect(marketingSectionsFor(may), name).toEqual([]);
      expect(settingsHomeFor(may), name).toBeNull();
      expect(marketingHomeFor(may), name).toBeNull();
      expect(quickActionsFor(may), name).toEqual([]);
      expect(adminHomeFor(may), name).toBeNull();
      expect(mayAny(may, ADMIN_MESSAGES_ACCESS), name).toBe(false);
    }
  });

  it("asks of each pill and section what its page asks, so a link never leads to 'not part of your role'", () => {
    const pageOf: Record<string, readonly unknown[]> = {
      Dashboard: ADMIN_PAGE_ACCESS.dashboard,
      Trips: ADMIN_PAGE_ACCESS.trips,
      Calendar: ADMIN_PAGE_ACCESS.calendar,
      Boats: ADMIN_PAGE_ACCESS.boats,
      Directory: ADMIN_PAGE_ACCESS.people,
      Money: ADMIN_PAGE_ACCESS.money,
      // Any one of its sections: Calendar, Idea Studio and Campaigns ask the same.
      Marketing: [
        ...ADMIN_PAGE_ACCESS.campaigns,
        ...ADMIN_PAGE_ACCESS.campaigns,
        ...ADMIN_PAGE_ACCESS.campaigns,
        ...ADMIN_PAGE_ACCESS.offers,
        ...ADMIN_PAGE_ACCESS.mailingList,
        ...ADMIN_PAGE_ACCESS.blog,
      ],
      "Business rules": ADMIN_PAGE_ACCESS.settings,
      "Workspace members": ADMIN_PAGE_ACCESS.team,
      "Add-ons": ADMIN_PAGE_ACCESS.addOns,
      "Idea Studio": ADMIN_PAGE_ACCESS.campaigns,
      Campaigns: ADMIN_PAGE_ACCESS.campaigns,
      Offers: ADMIN_PAGE_ACCESS.offers,
      "Mailing list": ADMIN_PAGE_ACCESS.mailingList,
      Blog: ADMIN_PAGE_ACCESS.blog,
      Regions: ADMIN_PAGE_ACCESS.settings,
      Automations: ADMIN_PAGE_ACCESS.settings,
      "Automated emails": ADMIN_PAGE_ACCESS.settings,
    };
    for (const item of [...ADMIN_NAV_ITEMS, ...ADMIN_SETTINGS_TABS]) {
      expect(item.access, item.label).toEqual(pageOf[item.label]);
    }
    // Marketing's Calendar shares its name with the day's calendar, not its access.
    const marketingPages: typeof pageOf = {
      ...pageOf,
      Calendar: pageOf.Campaigns,
    };
    for (const section of ADMIN_MARKETING_SECTIONS) {
      expect(section.access, section.label).toEqual(marketingPages[section.label]);
    }
    expect(ADMIN_MESSAGES_ACCESS).toEqual(ADMIN_PAGE_ACCESS.messages);
  });

  it("asks of each + item what its door and the page it lands on ask", () => {
    for (const name of Object.keys(VIEWERS)) {
      const may = mayFor(...VIEWERS[name]);
      for (const action of quickActionsFor(may)) {
        if (action.label === "New trip or lead") {
          expect(mayAny(may, ADMIN_PAGE_ACCESS.newTrip), name).toBe(true);
        }
        if (action.label === "New boat") {
          expect(mayAny(may, ADMIN_PAGE_ACCESS.boats), name).toBe(true);
        }
        if (action.label === "New owner") {
          expect(may({ owner: ["edit"] }), name).toBe(true);
          expect(mayAny(may, ADMIN_PAGE_ACCESS.owner), name).toBe(true);
        }
        if (action.label === "New person") {
          expect(may({ customer: ["edit", "view-all"] }), name).toBe(true);
          expect(mayAny(may, ADMIN_PAGE_ACCESS.people), name).toBe(true);
        }
      }
    }
  });
});

describe("the Directory and the Mailing list", () => {
  it("opens the Directory from its pill and New person, and finds it by its old name", () => {
    const pill = ADMIN_NAV_ITEMS.find((item) => item.label === "Directory");
    expect(pill?.href).toBe("/admin/directory");
    expect(pill?.keywords?.split(" ")).toEqual(expect.arrayContaining(["people", "clients"]));
    expect(ADMIN_QUICK_ACTIONS.find((a) => a.label === "New person")?.href).toBe(
      "/admin/directory?new=1"
    );
  });

  it("puts the Mailing list in Marketing, for those who send Campaigns", () => {
    const section = ADMIN_MARKETING_SECTIONS.find((tab) => tab.label === "Mailing list");
    expect(section?.href).toBe("/admin/marketing/mailing-list");
    expect(section?.access).toEqual(ADMIN_PAGE_ACCESS.campaigns);
    // Campaigns no longer stands in for the list in search.
    expect(ADMIN_MARKETING_SECTIONS.find((tab) => tab.label === "Campaigns")?.keywords).not.toMatch(
      /import|list/
    );
  });
});

describe("the Marketing pill", () => {
  const pill = ADMIN_NAV_ITEMS.find((item) => item.label === "Marketing")!;

  it("is the last pill, after Money, and opens its sections, the Calendar first", () => {
    expect(ADMIN_NAV_ITEMS.at(-1)).toBe(pill);
    expect(ADMIN_NAV_ITEMS.at(-2)?.label).toBe("Money");
    expect(labels(ADMIN_MARKETING_SECTIONS)).toEqual([
      "Calendar",
      "Idea Studio",
      "Campaigns",
      "Offers",
      "Mailing list",
      "Blog",
    ]);
    expect(ADMIN_MARKETING_SECTIONS.map((s) => s.href)).toEqual([
      "/admin/marketing/calendar",
      "/admin/marketing/ideas",
      "/admin/marketing/campaigns",
      "/admin/marketing/offers",
      "/admin/marketing/mailing-list",
      "/admin/marketing/blog",
    ]);
    expect(ADMIN_MARKETING_AREA).toEqual({
      label: "Marketing",
      sections: ADMIN_MARKETING_SECTIONS,
    });
  });

  it("lights for every page under /admin/marketing", () => {
    expect(pill.alsoActiveFor).toEqual([ADMIN_MARKETING_HREF]);
    expect(ADMIN_MARKETING_HREF).toBe("/admin/marketing");
  });

  it("shows to anyone who opens any one of its sections, and opens their first", () => {
    // Blog alone: a role that may edit posts but not send campaigns.
    const blogOnly: MayDo = (request) =>
      Object.keys(request).length === 1 && ("portal" in request || "blog" in request);
    expect(labels(marketingSectionsFor(blogOnly))).toEqual(["Blog"]);
    expect(marketingHomeFor(blogOnly)).toBe("/admin/marketing/blog");
    expect(navHrefFor(pill, blogOnly)).toBe("/admin/marketing/blog");
    expect(adminNavFor(blogOnly)).toEqual([
      expect.objectContaining({ label: "Marketing", href: "/admin/marketing/blog" }),
    ]);
    // A role with none of them gets no pill.
    expect(labels(adminNavFor(mayFor("finance")))).not.toContain("Marketing");
  });

  it("leaves every other pill on its own page", () => {
    const may = mayFor("admin");
    for (const item of ADMIN_NAV_ITEMS.filter((i) => i !== pill)) {
      expect(navHrefFor(item, may), item.label).toBe(item.href);
    }
  });
});

describe("Settings > Workspace members", () => {
  const section = ADMIN_SETTINGS_TABS.find((tab) => tab.href === ADMIN_MEMBERS_HREF);

  it("is the second section, at /admin/settings/members, for those who read the staff list", () => {
    expect(ADMIN_MEMBERS_HREF).toBe("/admin/settings/members");
    expect(ADMIN_SETTINGS_TABS[1]).toBe(section);
    expect(section?.label).toBe("Workspace members");
    expect(section?.access).toEqual(ADMIN_PAGE_ACCESS.team);
  });

  it("is still found by its old name, Team, and by staff", () => {
    expect(section?.keywords?.split(" ")).toEqual(expect.arrayContaining(["team", "staff"]));
  });
});

describe("the section rails", () => {
  const railOf = (area: { sections: readonly AdminSection[] }, ...roles: Role[]) =>
    labels(sectionsFor(area.sections, mayFor(...roles)));

  it("lists Settings as one list, with no Marketing section in it", () => {
    expect(ADMIN_SETTINGS_AREA).toEqual({ label: "Settings", sections: ADMIN_SETTINGS_TABS });
    expect(ADMIN_SETTINGS_TABS.every((tab) => tab.href.startsWith(ADMIN_SETTINGS_HREF))).toBe(true);
    expect(ADMIN_SETTINGS_TABS[0].href).toBe(ADMIN_SETTINGS_HREF);
  });

  it("shows admins and super admins every section of both", () => {
    for (const name of ADMIN_LIKE) {
      expect(railOf(ADMIN_SETTINGS_AREA, ...VIEWERS[name]), name).toEqual([
        "Business rules",
        "Workspace members",
        "Add-ons",
        "Regions",
        "Automations",
        "Automated emails",
      ]);
      expect(railOf(ADMIN_MARKETING_AREA, ...VIEWERS[name]), name).toEqual([
        "Calendar",
        "Idea Studio",
        "Campaigns",
        "Offers",
        "Mailing list",
        "Blog",
      ]);
    }
  });

  it("shows Operations and Finance Settings only, and Marketing Marketing only", () => {
    expect(railOf(ADMIN_SETTINGS_AREA, "ops")).toEqual([
      "Business rules",
      "Workspace members",
      "Add-ons",
      "Regions",
      "Automations",
      "Automated emails",
    ]);
    expect(railOf(ADMIN_SETTINGS_AREA, "finance")).toEqual([
      "Business rules",
      "Workspace members",
      "Regions",
      "Automations",
      "Automated emails",
    ]);
    expect(railOf(ADMIN_MARKETING_AREA, "ops")).toEqual([]);
    expect(railOf(ADMIN_MARKETING_AREA, "finance")).toEqual([]);
    expect(railOf(ADMIN_SETTINGS_AREA, "marketing")).toEqual([]);
    expect(railOf(ADMIN_MARKETING_AREA, "marketing")).toEqual([
      "Calendar",
      "Idea Studio",
      "Campaigns",
      "Offers",
      "Mailing list",
      "Blog",
    ]);
  });

  it("shows nothing outside the staff portal", () => {
    for (const name of ["broker", "captain", "customer"]) {
      expect(railOf(ADMIN_SETTINGS_AREA, ...VIEWERS[name]), name).toEqual([]);
      expect(railOf(ADMIN_MARKETING_AREA, ...VIEWERS[name]), name).toEqual([]);
    }
  });

  it("links only to pages that exist", () => {
    const adminDir = join(process.cwd(), "app", "(protected)");
    for (const { href, label } of [...ADMIN_SETTINGS_TABS, ...ADMIN_MARKETING_SECTIONS]) {
      expect(
        existsSync(join(adminDir, ...href.split("/").filter(Boolean), "page.tsx")),
        label
      ).toBe(true);
    }
  });
});

describe("menuWithPlaces", () => {
  const locations = (menu: ReturnType<typeof menuWithPlaces>) =>
    menu
      .find((item) => item.label === "Explore")
      ?.sections?.find((section) => section.title === "Locations")
      ?.items.map(({ label, href }) => ({ label, href }));
  const places = [{ label: "Hamptons", href: "/boats/search?region=hamptons" }];

  it("lists the places given under Locations, and leaves the rest of the menu alone", () => {
    const menu = menuWithPlaces(places);
    expect(locations(menu)).toEqual(places);
    const others = (m: typeof menu) =>
      m.flatMap((item) => item.sections ?? []).filter((section) => section.title !== "Locations");
    expect(others(menu)).toEqual(others(navigationData.main));
    expect(labels(menu)).toEqual(["Explore", "Contact"]);
  });

  it("Contact lists the ways to reach us, and List your boat sits under Owner Services", () => {
    const menu = menuWithPlaces(places);
    const contact = menu.find((item) => item.label === "Contact");
    expect(contact?.items?.map((item) => item.href)).toEqual([
      "tel:+13055218877",
      "mailto:contact@kosyachts.com",
      "/#request-to-book",
      "/faq",
    ]);
    const owners = menu
      .flatMap((item) => item.sections ?? [])
      .find((section) => section.title === "Owner Services");
    expect(owners?.items[0]).toMatchObject({ href: "/list-your-boat" });
  });

  it("keeps the towns when there are no places to go by", () => {
    expect(locations(menuWithPlaces([]))?.map((place) => place.label)).toEqual([
      "Miami",
      "Fort Lauderdale",
      "Naples",
      "West Palm Beach",
    ]);
  });
});

describe("activeSectionHref", () => {
  const settingsActive = (path: string) => activeSectionHref(ADMIN_SETTINGS_TABS, path);
  const marketingActive = (path: string) => activeSectionHref(ADMIN_MARKETING_SECTIONS, path);

  it("lights Business rules on the gear's own page and anything not under a section", () => {
    expect(settingsActive("/admin/settings")).toBe("/admin/settings");
    expect(settingsActive("/admin/settings/")).toBe("/admin/settings");
    expect(settingsActive("/admin/settings/elsewhere")).toBe("/admin/settings");
  });

  it("lights the section a page sits under, its editors included", () => {
    expect(settingsActive("/admin/settings/members")).toBe("/admin/settings/members");
    expect(settingsActive("/admin/settings/add-ons")).toBe("/admin/settings/add-ons");
    expect(settingsActive("/admin/settings/regions")).toBe("/admin/settings/regions");
    expect(settingsActive("/admin/settings/automations")).toBe("/admin/settings/automations");
    expect(marketingActive("/admin/marketing/calendar")).toBe("/admin/marketing/calendar");
    expect(marketingActive("/admin/marketing/ideas")).toBe("/admin/marketing/ideas");
    expect(marketingActive("/admin/marketing/campaigns")).toBe("/admin/marketing/campaigns");
    expect(marketingActive("/admin/marketing/campaigns/123")).toBe("/admin/marketing/campaigns");
    expect(marketingActive("/admin/marketing/mailing-list")).toBe("/admin/marketing/mailing-list");
    expect(marketingActive("/admin/marketing/blog")).toBe("/admin/marketing/blog");
    expect(marketingActive("/admin/marketing/blog/create")).toBe("/admin/marketing/blog");
    expect(marketingActive("/admin/marketing/blog/x/edit")).toBe("/admin/marketing/blog");
  });

  it("doesn't light a section for a path that only starts with its name, or is outside the area", () => {
    expect(settingsActive("/admin/settings/membership")).toBe("/admin/settings");
    expect(marketingActive("/admin/marketing/blogroll")).toBeNull();
    expect(marketingActive("/admin/marketingly")).toBeNull();
    expect(settingsActive("/admin/marketing/blog")).toBeNull();
  });
});
