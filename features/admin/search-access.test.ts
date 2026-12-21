import { describe, expect, it } from "vitest";
import { rolesCan, type Role } from "@/shared/lib/auth/permissions";
import { ADMIN_PAGE_ACCESS } from "./page-access";
import {
  SEARCH_SCOPES,
  SEARCH_SCOPE_ACCESS,
  searchScopesFor,
  type SearchScope,
} from "./search-access";

const scopesOf = (...roles: Role[]) => searchScopesFor((request) => rolesCan(roles, request));

/**
 * What the admin's search reads for each role (searchAdmin asks each kind on
 * its own). Admins and super admins find everything, as today.
 */
describe("searchScopesFor", () => {
  it("finds every kind for admins and super admins", () => {
    for (const roles of [
      ["admin"],
      ["admin", "superadmin"],
      ["superadmin"],
      ["admin", "broker"],
    ] as Role[][]) {
      expect(scopesOf(...roles), roles.join(",")).toEqual([...SEARCH_SCOPES]);
    }
  });

  it("finds every kind for Operations", () => {
    expect(scopesOf("ops")).toEqual(["trips", "leads", "guests", "people", "owners", "boats"]);
  });

  it("finds everything but boats for Finance, whose role has no boat page", () => {
    expect(scopesOf("finance")).toEqual(["trips", "leads", "guests", "people", "owners"]);
  });

  it("finds nothing for Marketing, a broker, a captain, crew or a guest", () => {
    for (const role of ["marketing", "broker", "captain", "crew", "customer"] as Role[]) {
      expect(scopesOf(role), role).toEqual([]);
    }
  });

  it("asks of each kind at least what the page its hits open asks", () => {
    const pageOf: Record<SearchScope, readonly Parameters<typeof rolesCan>[1][]> = {
      trips: ADMIN_PAGE_ACCESS.trips,
      leads: ADMIN_PAGE_ACCESS.lead,
      guests: ADMIN_PAGE_ACCESS.person,
      people: ADMIN_PAGE_ACCESS.person,
      owners: ADMIN_PAGE_ACCESS.owner,
      boats: ADMIN_PAGE_ACCESS.boats,
    };
    const roles: Role[] = [
      "admin",
      "superadmin",
      "ops",
      "finance",
      "marketing",
      "broker",
      "captain",
      "crew",
      "customer",
    ];
    for (const role of roles) {
      for (const scope of SEARCH_SCOPES) {
        if (!rolesCan([role], SEARCH_SCOPE_ACCESS[scope])) continue;
        const opens = pageOf[scope].some((request) => rolesCan([role], request));
        expect(opens, `${role} finds ${scope} but can't open them`).toBe(true);
      }
    }
  });
});
