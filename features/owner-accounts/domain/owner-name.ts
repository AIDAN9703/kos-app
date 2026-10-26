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

/** What a viewer who may not know the owner reads in their name's place. */
export const HIDDEN_OWNER = "the owner";

/**
 * The owner's name for this viewer (PORTALS 5.1): admins, and team brokers
 * on their own trips, see it; outside brokers read "the owner", so they
 * can't go around KOS. KOS fleet is KOS's own, so it always shows.
 */
export function ownerNameFor(name: string, isHouse: boolean, seesOwners: boolean): string {
  return seesOwners || isHouse ? name : HIDDEN_OWNER;
}
