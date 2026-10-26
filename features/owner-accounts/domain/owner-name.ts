/** Words a business name ends in that staff leave off when they say it. */
const BUSINESS_WORDS = new Set([
  "llc",
  "l.l.c.",
  "inc",
  "inc.",
  "co",
  "co.",
  "corp",
  "corp.",
  "corporation",
  "company",
  "ltd",
  "ltd.",
  "charter",
  "charters",
  "marine",
  "yacht",
  "yachts",
  "boat",
  "boats",
  "rentals",
  "group",
  "holdings",
  "management",
]);

/** The name KOS's own boats go under (PORTALS 2.2), never shortened. */
export const KOS_FLEET = "KOS fleet";

/**
 * An owner as staff say it (PORTALS 9.1, "Answer for Harbor Line"): the
 * business words at the end left off, so "Harbor Line Charters" is "Harbor
 * Line" and "Bayview Marine LLC" is "Bayview". A person's name stays whole,
 * the first word always stays, and KOS's own record is always "KOS fleet".
 * Pure: Needs you and the owner face name the owner the same way.
 */
export function ownerShortName(name: string, isHouse = false): string {
  if (isHouse) return KOS_FLEET;
  const words = name.trim().split(/\s+/).filter(Boolean);
  const bare = (word: string) => word.toLowerCase().replace(/,$/, "");
  while (words.length > 1 && BUSINESS_WORDS.has(bare(words[words.length - 1]))) words.pop();
  return words.join(" ").replace(/,$/, "") || name.trim();
}
