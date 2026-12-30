/** How many boats the search loads at a time: the first lot with the page, each next lot as the guest scrolls. */
export const SEARCH_PAGE_SIZE = 12;

/** URL params that change what's on screen but not which boats are found. */
const NOT_FILTERS = ["page", "map"];

/**
 * The search as one string: every filter and the order, without the params
 * that find nothing (the map switch, an old link's page number). Two URLs
 * with the same one show the same boats, so it names the list that's loaded.
 */
export function searchKey(searchParams: URLSearchParams): string {
  const params = new URLSearchParams(searchParams.toString());
  for (const key of NOT_FILTERS) params.delete(key);
  params.sort();
  return params.toString();
}
