/**
 * "List only" (rule 14.2): someone KOS knows only as an address on the
 * mailing list. They came from an import, the news page's form or Add person,
 * and have no login, no trip and no lead. They get marketing email like
 * anyone, but aren't a guest yet: the Directory, the guest counts and the
 * Dashboard leave them out, and the guest picker ranks them last. Worked out
 * each time it's read, never stored, so the moment they sign up, ask or book
 * they are a guest like any other. In SQL: listOnlySql
 * (queries/list-only.reads.ts). Pure.
 */

/** customer.source of an imported list: "import:Boat show 2026". */
export const IMPORT_SOURCE_PREFIX = "import:";

/** customer.source of someone who joined with the news page's form. */
export const NEWS_SOURCE = "news";

/** customer.source of someone staff put on the mailing list by hand (Add person). */
export const ADDED_SOURCE = "added";

/** They came in as an address for the mailing list, not as a guest. */
export function isListSource(source: string): boolean {
  return (
    source === NEWS_SOURCE || source === ADDED_SOURCE || source.startsWith(IMPORT_SOURCE_PREFIX)
  );
}

export interface ListOnlyFacts {
  /** customer.source: where they first came from. It never changes. */
  source: string;
  hasLogin: boolean;
  /** Any trip but an unpaid checkout the team doesn't see yet (trip.hidden_until_paid). */
  hasTrip: boolean;
  /** Any inquiry, closed ones included. */
  hasLead: boolean;
}

export function isListOnly(p: ListOnlyFacts): boolean {
  return isListSource(p.source) && !p.hasLogin && !p.hasTrip && !p.hasLead;
}
