import { describe, expect, it } from "vitest";
import { rolesCan, type Role } from "@/shared/lib/auth/permissions";
import { ADMIN_PAGE_ACCESS } from "./page-access";

/**
 * What each admin page asks before it opens (requirePage). Admins and super
 * admins open every page as they do today; a page's list is never empty, so
 * every page names the permission its main door checks.
 */
describe("ADMIN_PAGE_ACCESS", () => {
  const mayOpen = (roles: Role[], anyOf: readonly Parameters<typeof rolesCan>[1][]) =>
    anyOf.some((request) => rolesCan(roles, request));

  it("lets a plain admin and a super admin open every admin page", () => {
    for (const roles of [["admin"], ["admin", "superadmin"], ["superadmin"]] as Role[][]) {
      for (const [page, anyOf] of Object.entries(ADMIN_PAGE_ACCESS)) {
        expect(mayOpen(roles, anyOf), `${roles.join(",")} ${page}`).toBe(true);
      }
    }
  });

  it("names at least one permission for every page", () => {
    for (const [page, anyOf] of Object.entries(ADMIN_PAGE_ACCESS)) {
      expect(anyOf.length, page).toBeGreaterThan(0);
    }
  });

  it("keeps the KOS Agent behind the portal and KOS's economics, which a broker never holds", () => {
    expect(ADMIN_PAGE_ACCESS.assistant).toEqual([
      { portal: ["admin"], trip: ["view-all", "view-economics"] },
    ]);
    expect(mayOpen(["broker"], ADMIN_PAGE_ACCESS.assistant)).toBe(false);
  });

  it("opens Money for anyone holding one of its tabs", () => {
    expect(ADMIN_PAGE_ACCESS.money.length).toBe(4);
    expect(mayOpen(["broker"], ADMIN_PAGE_ACCESS.money)).toBe(false);
  });

  /** The pages each department role opens; every other page is "not part of your role". */
  const pagesFor = (roles: Role[]) =>
    Object.entries(ADMIN_PAGE_ACCESS)
      .filter(([, anyOf]) => mayOpen(roles, anyOf))
      .map(([page]) => page)
      .sort();

  it("opens the Dashboard for everyone who reads every trip, never for Marketing or a broker", () => {
    for (const roles of [["admin"], ["superadmin"], ["ops"], ["finance"]] as Role[][]) {
      expect(mayOpen(roles, ADMIN_PAGE_ACCESS.dashboard), roles.join(",")).toBe(true);
    }
    expect(mayOpen(["marketing"], ADMIN_PAGE_ACCESS.dashboard)).toBe(false);
    expect(mayOpen(["broker"], ADMIN_PAGE_ACCESS.dashboard)).toBe(false);
  });

  it("opens Campaigns, Offers, the Mailing list and the Blog for Marketing, and nothing else", () => {
    expect(pagesFor(["marketing"])).toEqual(["blog", "campaigns", "mailingList", "offers"]);
  });

  it("lets only those who may give a discount make or change an offer", () => {
    for (const roles of [["marketing"], ["ops"], ["finance"], ["broker"]] as Role[][]) {
      expect(mayOpen(roles, ADMIN_PAGE_ACCESS.editOffer), roles.join(",")).toBe(false);
    }
    // Operations and Finance see no Marketing at all.
    expect(mayOpen(["ops"], ADMIN_PAGE_ACCESS.offers)).toBe(false);
    expect(mayOpen(["finance"], ADMIN_PAGE_ACCESS.offers)).toBe(false);
  });

  it("opens the day's work for Operations, and Workspace members to read: no Money's KOS side, no KOS Agent, no Campaigns or Blog", () => {
    expect(pagesFor(["ops"])).toEqual(
      [
        "addOns",
        "boats",
        "calendar",
        "dashboard",
        "lead",
        "messages",
        "money",
        "newTrip",
        "owner",
        "people",
        "person",
        "settings",
        "team",
        "trips",
      ].sort()
    );
  });

  it("opens the money and the reading pages for Finance (Workspace members too), never a page that only changes things", () => {
    expect(pagesFor(["finance"])).toEqual(
      [
        "assistant",
        "calendar",
        "dashboard",
        "lead",
        "messages",
        "money",
        "owner",
        "people",
        "person",
        "settings",
        "team",
        "trips",
      ].sort()
    );
  });
});
