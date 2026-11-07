import { describe, expect, it } from "vitest";
import {
  AREA_LINKS,
  areasFor,
  brokerNavItems,
  portalsFor,
  profileAreasFor,
} from "./navigation-data";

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
    isAdmin: true,
    isBroker: true,
    isOwner: true,
    isCaptain: true,
    isCrew: true,
  };
  const nothing = {
    isAdmin: false,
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

  it("lists nothing for guests", () => {
    expect(areasFor(nothing)).toEqual([]);
    expect(profileAreasFor(nothing)).toEqual([]);
  });
});
