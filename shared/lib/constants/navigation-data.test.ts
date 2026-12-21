import { describe, expect, it } from "vitest";
import {
  ADMIN_BELL_ACCESS,
  ADMIN_MESSAGES_ACCESS,
  ADMIN_NAV_ITEMS,
  ADMIN_QUICK_ACTIONS,
  ADMIN_SETTINGS_TABS,
  AREA_LINKS,
  adminHomeFor,
  adminNavFor,
  areasFor,
  brokerNavItems,
  mayAny,
  portalsFor,
  profileAreasFor,
  quickActionsFor,
  settingsHomeFor,
  settingsTabsFor,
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
  const ALL_PILLS = ["Dashboard", "Trips", "Calendar", "Boats", "People", "Money"];
  const ALL_TABS = ["Business rules", "Add-ons", "Campaigns", "Blog", "Regions", "Automations"];
  const ALL_NEW = ["New trip or lead", "New boat", "New owner", "New person"];

  it("gives admins and super admins every pill, tab and + item, as today", () => {
    expect(labels(ADMIN_NAV_ITEMS)).toEqual(ALL_PILLS);
    expect(labels(ADMIN_SETTINGS_TABS)).toEqual(ALL_TABS);
    expect(labels(ADMIN_QUICK_ACTIONS)).toEqual(ALL_NEW);
    for (const name of ADMIN_LIKE) {
      const may = mayFor(...VIEWERS[name]);
      expect(labels(adminNavFor(may)), name).toEqual(ALL_PILLS);
      expect(labels(settingsTabsFor(may)), name).toEqual(ALL_TABS);
      expect(labels(quickActionsFor(may)), name).toEqual(ALL_NEW);
      expect(settingsHomeFor(may), name).toBe("/admin/settings");
      expect(adminHomeFor(may), name).toEqual({ href: "/admin", label: "Dashboard" });
      expect(mayAny(may, ADMIN_BELL_ACCESS), name).toBe(true);
      expect(mayAny(may, ADMIN_MESSAGES_ACCESS), name).toBe(true);
    }
  });

  it("gives Operations the day's work: every pill, the working tabs and every + item", () => {
    const may = mayFor("ops");
    expect(labels(adminNavFor(may))).toEqual(ALL_PILLS);
    expect(labels(settingsTabsFor(may))).toEqual([
      "Business rules",
      "Add-ons",
      "Regions",
      "Automations",
    ]);
    expect(labels(quickActionsFor(may))).toEqual(ALL_NEW);
    expect(settingsHomeFor(may)).toBe("/admin/settings");
    expect(adminHomeFor(may)?.href).toBe("/admin");
    expect(mayAny(may, ADMIN_BELL_ACCESS)).toBe(true);
    expect(mayAny(may, ADMIN_MESSAGES_ACCESS)).toBe(true);
  });

  it("gives Finance the reading pills, no Boats, and nothing to start", () => {
    const may = mayFor("finance");
    expect(labels(adminNavFor(may))).toEqual(["Dashboard", "Trips", "Calendar", "People", "Money"]);
    expect(labels(settingsTabsFor(may))).toEqual(["Business rules", "Regions", "Automations"]);
    expect(quickActionsFor(may)).toEqual([]);
    expect(adminHomeFor(may)?.href).toBe("/admin");
    expect(mayAny(may, ADMIN_BELL_ACCESS)).toBe(true);
    expect(mayAny(may, ADMIN_MESSAGES_ACCESS)).toBe(true);
  });

  it("gives Marketing no pills, no bell and no Messages: the gear opens on Campaigns and Blog", () => {
    const may = mayFor("marketing");
    expect(adminNavFor(may)).toEqual([]);
    expect(labels(settingsTabsFor(may))).toEqual(["Campaigns", "Blog"]);
    expect(settingsHomeFor(may)).toBe("/admin/settings/campaigns");
    expect(quickActionsFor(may)).toEqual([]);
    expect(adminHomeFor(may)).toEqual({ href: "/admin/settings/campaigns", label: "Campaigns" });
    expect(mayAny(may, ADMIN_BELL_ACCESS)).toBe(false);
    expect(mayAny(may, ADMIN_MESSAGES_ACCESS)).toBe(false);
  });

  it("offers nothing of the admin's to a broker, captain or guest", () => {
    for (const name of ["broker", "captain", "customer"]) {
      const may = mayFor(...VIEWERS[name]);
      expect(adminNavFor(may), name).toEqual([]);
      expect(settingsTabsFor(may), name).toEqual([]);
      expect(settingsHomeFor(may), name).toBeNull();
      expect(quickActionsFor(may), name).toEqual([]);
      expect(adminHomeFor(may), name).toBeNull();
      expect(mayAny(may, ADMIN_MESSAGES_ACCESS), name).toBe(false);
    }
  });

  it("asks of each pill and tab what its page asks, so a link never leads to 'not part of your role'", () => {
    const pageOf: Record<string, readonly unknown[]> = {
      Dashboard: ADMIN_PAGE_ACCESS.dashboard,
      Trips: ADMIN_PAGE_ACCESS.trips,
      Calendar: ADMIN_PAGE_ACCESS.calendar,
      Boats: ADMIN_PAGE_ACCESS.boats,
      People: ADMIN_PAGE_ACCESS.people,
      Money: ADMIN_PAGE_ACCESS.money,
      "Business rules": ADMIN_PAGE_ACCESS.settings,
      "Add-ons": ADMIN_PAGE_ACCESS.addOns,
      Campaigns: ADMIN_PAGE_ACCESS.campaigns,
      Blog: ADMIN_PAGE_ACCESS.blog,
      Regions: ADMIN_PAGE_ACCESS.settings,
      Automations: ADMIN_PAGE_ACCESS.settings,
    };
    for (const item of [...ADMIN_NAV_ITEMS, ...ADMIN_SETTINGS_TABS]) {
      expect(item.access, item.label).toEqual(pageOf[item.label]);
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
