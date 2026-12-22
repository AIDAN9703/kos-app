import { describe, expect, it } from "vitest";
import {
  DIRECTORY_OWNERS_HREF,
  movedOutOfDirectory,
  oldContactsTarget,
  oldCustomersTarget,
  oldOwnersListTarget,
  oldOwnerTarget,
  oldPeopleListTarget,
  oldPersonTarget,
  oldUsersTarget,
  TEAM_HREF,
} from "./old-addresses";
import { ADMIN_MEMBERS_HREF } from "@/shared/lib/constants/navigation-data";

describe("oldPeopleListTarget (the old /admin/people list)", () => {
  it("goes to the Directory with every parameter kept", () => {
    expect(oldPeopleListTarget({})).toBe("/admin/directory");
    expect(oldPeopleListTarget({ role: "owner" })).toBe("/admin/directory?role=owner");
    expect(
      oldPeopleListTarget({ search: "maria", role: "guest", emailOk: "true", page: "3", new: "1" })
    ).toBe("/admin/directory?search=maria&role=guest&emailOk=true&page=3&new=1");
  });

  it("sends the mailing list to Marketing > Mailing list, keeping its search, list, filter and page", () => {
    expect(oldPeopleListTarget({ list: "email" })).toBe("/admin/marketing/mailing-list");
    expect(
      oldPeopleListTarget({
        list: "email",
        search: "a&b",
        source: "import:Boat show",
        filter: "unsubscribed",
        page: "2",
        limit: "50",
        // People's own filters mean nothing there, so they're dropped.
        emailOk: "true",
        role: "guest",
      })
    ).toBe(
      "/admin/marketing/mailing-list?search=a%26b&source=import%3ABoat+show&filter=unsubscribed&page=2&limit=50"
    );
  });

  it("sends the staff views to the Settings section's own address", () => {
    expect(TEAM_HREF).toBe(ADMIN_MEMBERS_HREF);
  });

  it("sends the old Staff pill to Settings > Workspace members", () => {
    expect(oldPeopleListTarget({ role: "staff" })).toBe("/admin/settings/members");
    expect(oldPeopleListTarget({ role: "staff", search: "x", page: "2" })).toBe(
      "/admin/settings/members"
    );
  });

  it("reads the first of a repeated key, as the page's parser does", () => {
    expect(oldPeopleListTarget({ list: ["email", "x"] })).toBe("/admin/marketing/mailing-list");
    expect(oldPeopleListTarget({ role: ["staff"] })).toBe("/admin/settings/members");
  });
});

describe("movedOutOfDirectory (the Directory's own old forms)", () => {
  it("is null for a view the Directory still has", () => {
    expect(movedOutOfDirectory({})).toBeNull();
    expect(movedOutOfDirectory({ role: "broker", search: "x" })).toBeNull();
    expect(movedOutOfDirectory({ list: "other" })).toBeNull();
  });

  it("moves ?list=email and ?role=staff out, as the old list does", () => {
    expect(movedOutOfDirectory({ list: "email", search: "kim", page: "4" })).toBe(
      "/admin/marketing/mailing-list?search=kim&page=4"
    );
    expect(movedOutOfDirectory({ role: "staff" })).toBe("/admin/settings/members");
  });
});

describe("one person or owner", () => {
  it("keeps the id, encoded, and every parameter (?promote=, the tab)", () => {
    expect(oldPersonTarget("c-1")).toBe("/admin/directory/c-1");
    expect(oldPersonTarget("c-1", { promote: "captain", tab: "trips" })).toBe(
      "/admin/directory/c-1?promote=captain&tab=trips"
    );
    expect(oldPersonTarget("a/b")).toBe("/admin/directory/a%2Fb");
  });

  it("puts an owner on the Directory's owner face", () => {
    expect(oldOwnerTarget("o-1")).toBe("/admin/directory/owners/o-1");
    expect(oldOwnerTarget("o 1", { x: "y" })).toBe("/admin/directory/owners/o%201?x=y");
    expect(DIRECTORY_OWNERS_HREF).toBe("/admin/directory?role=owner");
  });

  it("sends the owner faces' parent and the old Owners page to the Owners pill, keeping the query", () => {
    expect(oldOwnersListTarget()).toBe(DIRECTORY_OWNERS_HREF);
    expect(oldOwnersListTarget({})).toBe("/admin/directory?role=owner");
    expect(oldOwnersListTarget({ search: "bay", page: "2" })).toBe(
      "/admin/directory?role=owner&search=bay&page=2"
    );
    // The pill is always Owners, whatever role the link carried.
    expect(oldOwnersListTarget({ role: "guest", search: "bay" })).toBe(
      "/admin/directory?role=owner&search=bay"
    );
  });
});

describe("the older pages go straight to the new homes", () => {
  it("sends Users to the Directory with its search and view as a pill", () => {
    expect(oldUsersTarget({})).toBe("/admin/directory");
    expect(oldUsersTarget({ search: "  sam ", view: "captain" })).toBe(
      "/admin/directory?search=sam&role=crew"
    );
    expect(oldUsersTarget({ view: "customer" })).toBe("/admin/directory?role=guest");
    expect(oldUsersTarget({ view: "deactivated" })).toBe("/admin/directory?deactivated=true");
    expect(oldUsersTarget({ view: "unknown", newUser: "true" })).toBe("/admin/directory?new=1");
  });

  it("sends Users' Admins view to Settings > Workspace members", () => {
    expect(oldUsersTarget({ view: "admin", search: "x" })).toBe("/admin/settings/members");
  });

  it("sends Customers to the Guests pill", () => {
    expect(oldCustomersTarget({})).toBe("/admin/directory?role=guest");
    expect(oldCustomersTarget({ search: " lee " })).toBe("/admin/directory?role=guest&search=lee");
  });

  it("sends Marketing > Contacts to the Mailing list, its ?list= as ?source=", () => {
    expect(oldContactsTarget({})).toBe("/admin/marketing/mailing-list");
    expect(oldContactsTarget({ search: "kim", list: "import:Boat show", filter: "pending" })).toBe(
      "/admin/marketing/mailing-list?search=kim&source=import%3ABoat+show&filter=pending"
    );
  });
});
