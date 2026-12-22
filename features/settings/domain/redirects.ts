/**
 * The pages that moved (behind the gear, then to the Marketing pill; PORTALS
 * 3.4) redirect with the old link's query string, so a bookmarked filter or
 * page still lands.
 */
export function withSearchParams(
  path: string,
  params: Record<string, string | string[] | undefined>
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const values = Array.isArray(value) ? value : value === undefined ? [] : [value];
    for (const v of values) query.append(key, v);
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}
