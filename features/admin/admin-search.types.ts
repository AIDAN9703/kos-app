/**
 * The command bar's search results (client-safe). The server ranks them
 * (admin-search.rank.ts), so the bar shows them in the order they come.
 */

/** What a hit is, in the order the bar lists the groups when nothing ranks higher. */
export const ADMIN_SEARCH_KINDS = ["trip", "lead", "person", "owner", "boat"] as const;
export type AdminSearchKind = (typeof ADMIN_SEARCH_KINDS)[number];

/**
 * Why a hit matched:
 * - `number`: the query is this trip's number ("KOS-1051", "1051")
 * - `amount`: the query is a money amount this trip owes or was paid ("1850", "$1,850.00")
 * - `text`: a name, email, phone or other words
 */
type AdminSearchMatch = "number" | "amount" | "text";

export interface AdminSearchHit {
  kind: AdminSearchKind;
  id: string;
  title: string;
  subtitle?: string;
  url: string;
  match: AdminSearchMatch;
  /** A person who is only an address on the mailing list: ranked after everything else. */
  listOnly?: boolean;
}
