import { describe, expect, it } from "vitest";

import {
  PROFILE_NAV_ITEMS,
  isProfileFocusRoute,
  isProfileMessagesRoute,
  roleNavItems,
  showsProfileTabs,
} from "./profile.nav";

/** The profile rail lists a person's places in the one order the menus and the landing use. */

const nobody = { isAdmin: false, isBroker: false, isOwner: false, isCaptain: false, isCrew: false };

describe("roleNavItems", () => {
  it("lists admin, then broker, then owner, then the captain dashboard", () => {
    const all = roleNavItems({
      ...nobody,
      isAdmin: true,
      isBroker: true,
      isOwner: true,
      isCaptain: true,
    });
    expect(all.map(({ href, label }) => [href, label])).toEqual([
      ["/admin", "Admin"],
      ["/brokers", "Broker portal"],
      ["/owner", "Owner portal"],
      ["/profile/captain", "Captain dashboard"],
    ]);
    expect(roleNavItems({ ...nobody, isOwner: true, isBroker: true }).map((i) => i.href)).toEqual([
      "/brokers",
      "/owner",
    ]);
  });

  it("lists Crew trips for crew who aren't captains", () => {
    expect(
      roleNavItems({ ...nobody, isCrew: true }).map(({ href, label }) => [href, label])
    ).toEqual([["/profile/crew", "Crew trips"]]);
    expect(roleNavItems({ ...nobody, isCaptain: true, isCrew: true }).map((i) => i.href)).toEqual([
      "/profile/captain",
    ]);
  });

  it("lists nothing for guests", () => {
    expect(roleNavItems(nobody)).toEqual([]);
  });
});

describe("the profile frame's routes", () => {
  it("gives one trip's page the whole width", () => {
    expect(isProfileFocusRoute("/profile/trips/0a1b2c3d")).toBe(true);
    expect(isProfileFocusRoute("/profile/trips/0a1b2c3d/")).toBe(true);
    expect(isProfileFocusRoute("/profile/trips")).toBe(false);
    expect(isProfileFocusRoute("/profile")).toBe(false);
    expect(isProfileFocusRoute("/profile/messages/0a1b2c3d")).toBe(false);
  });

  it("hides the phone tabs on a trip's page and in an open conversation", () => {
    expect(showsProfileTabs("/profile")).toBe(true);
    expect(showsProfileTabs("/profile/trips")).toBe(true);
    expect(showsProfileTabs("/profile/messages")).toBe(true);
    expect(showsProfileTabs("/profile/settings")).toBe(true);
    expect(showsProfileTabs("/profile/trips/0a1b2c3d")).toBe(false);
    expect(showsProfileTabs("/profile/messages/0a1b2c3d")).toBe(false);
  });

  it("knows Messages, the list and each conversation, and nothing that only starts like it", () => {
    expect(isProfileMessagesRoute("/profile/messages")).toBe(true);
    expect(isProfileMessagesRoute("/profile/messages/0a1b2c3d")).toBe(true);
    expect(isProfileMessagesRoute("/profile/messagesx")).toBe(false);
    expect(isProfileMessagesRoute("/profile/trips/0a1b2c3d")).toBe(false);
  });

  it("names the phone tabs in one short word each", () => {
    expect(PROFILE_NAV_ITEMS.map((item) => item.shortLabel ?? item.label)).toEqual([
      "Overview",
      "Trips",
      "Messages",
      "Account",
    ]);
  });
});
