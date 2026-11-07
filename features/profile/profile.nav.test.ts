import { describe, expect, it } from "vitest";

import { roleNavItems } from "./profile.nav";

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
