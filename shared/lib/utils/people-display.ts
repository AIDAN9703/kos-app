/** Display helpers for people (admins, customers) shared across admin surfaces. */

/** A name's words, without their punctuation. */
function nameWords(name: string): string[] {
  return name
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
}

/** "Maria Alvarez" → "MA", "bayview marine llc" → "BM", "" → "?". Avatars' fallback (the People rows, the top bar). */
export function initials(name: string): string {
  const words = nameWords(name);
  if (words.length === 0) return "?";
  const first = words[0][0];
  const second = words.length > 1 ? words[1][0] : (words[0][1] ?? "");
  return `${first}${second}`.toUpperCase();
}

/** A person's monogram: "Ada Reyes" → "AR", but one name alone ("Dan", a captain's first name) → "D". */
export function personInitials(name: string): string {
  const letters = initials(name);
  return nameWords(name).length === 1 ? letters.slice(0, 1) : letters;
}

export function adminInitials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Logins made for people with no address of their own (captains, mostly)
 * carry a stand-in address at this domain; nothing is ever delivered there.
 */
const PLACEHOLDER_EMAIL_DOMAIN = "@kos.placeholder";

/** A stand-in login address ("leo.captain@kos.placeholder"): never offer to write to it. */
export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase().endsWith(PLACEHOLDER_EMAIL_DOMAIN);
}

/** The address to write to, or null when there's none or it's a stand-in. */
export function mailableEmail(email: string | null | undefined): string | null {
  return email && !isPlaceholderEmail(email) ? email : null;
}
