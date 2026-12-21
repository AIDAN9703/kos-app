import type { PermissionRequest } from "@/shared/lib/auth/permissions";

/**
 * What the admin's search (⌘K) reads, kind by kind, and what each needs: the
 * permission to read every one of them, and the page its hits open. The
 * search asks each kind on its own (searchAdmin), so a staff role finds only
 * what it may read and open, and one with none (Marketing) gets pages only.
 * Admins and super admins hold every one (search-access.test.ts). Pure.
 *
 * Guests (customer records) and people with a login (logins and brokers)
 * are read apart; both come back as one hit per person, on the person page.
 */
export const SEARCH_SCOPES = ["trips", "leads", "guests", "people", "owners", "boats"] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];

/**
 * Each kind's permission, as its reads and its page ask (ADMIN_PAGE_ACCESS
 * names the pages' own; search-access.test.ts keeps the two in step).
 */
export const SEARCH_SCOPE_ACCESS: Record<SearchScope, PermissionRequest> = {
  // Every trip, by number, guest, boat or an amount on the guest's side (its total, deposit,
  // balance or a payment); the trip page opens on trip:view.
  trips: { trip: ["view-all"] },
  // Every lead; the lead page opens on inquiry:view.
  leads: { inquiry: ["view-all"] },
  // Every guest record, on the person page (user:get, customer:view, trip:view-all).
  guests: { user: ["get"], customer: ["view", "view-all"], trip: ["view-all"] },
  // Every login and broker record, on the person page.
  people: { user: ["list", "get"], customer: ["view"], trip: ["view-all"] },
  // Every owner record, on the owner page.
  owners: { owner: ["view"], trip: ["view-all"] },
  // Every boat, on the boat page.
  boats: { boat: ["edit"] },
};

/** The kinds this viewer's role finds, in SEARCH_SCOPES' order. */
export function searchScopesFor(may: (request: PermissionRequest) => boolean): SearchScope[] {
  return SEARCH_SCOPES.filter((scope) => may(SEARCH_SCOPE_ACCESS[scope]));
}
