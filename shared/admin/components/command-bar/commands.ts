/**
 * The command bar's own rows (the pages and the + actions), found by their
 * words. Pure, so it's tested on its own.
 */

export interface CommandWords {
  label: string;
  /** More words it's found by, space separated. */
  keywords?: string;
}

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/**
 * The items every word of the query starts a word of (label or keywords),
 * those whose label starts with the query first. An empty query keeps them all.
 */
export function matchCommands<T extends CommandWords>(query: string, items: readonly T[]): T[] {
  const typed = wordsOf(query);
  if (typed.length === 0) return [...items];
  const q = query.trim().toLowerCase();
  return items
    .map((item, order) => ({ item, order, words: wordsOf(`${item.label} ${item.keywords ?? ""}`) }))
    .filter(({ words }) => typed.every((t) => words.some((w) => w.startsWith(t))))
    .sort((a, b) => {
      const aLead = a.item.label.toLowerCase().startsWith(q) ? 0 : 1;
      const bLead = b.item.label.toLowerCase().startsWith(q) ? 0 : 1;
      return aLead - bLead || a.order - b.order;
    })
    .map(({ item }) => item);
}
