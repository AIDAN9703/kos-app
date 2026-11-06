import { describe, expect, it } from "vitest";
import { AREA_LINKS, areasFor, brokerNavItems, portalsFor } from "./navigation-data";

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
  const everything = { isAdmin: true, isBroker: true, isOwner: true, isCaptain: true };
  const nothing = { isAdmin: false, isBroker: false, isOwner: false, isCaptain: false };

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

  it("lists nothing for crew and guests", () => {
    expect(areasFor(nothing)).toEqual([]);
  });
});
