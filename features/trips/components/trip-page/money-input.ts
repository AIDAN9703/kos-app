/**
 * Dollar inputs on the trip page and the composer: typed as dollars, kept as
 * whole cents everywhere else. Pure, so the forms and their tests share it.
 */

/** Cents as the text a dollar input starts with: 125050 → "1250.50"; null → "". */
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toFixed(2);
}

/** What someone typed as whole cents ("$1,250.5" → 125050), or null when it's blank or not an amount. */
export function inputToCents(text: string): number | null {
  const t = text.trim().replace(/^\$/, "").replaceAll(",", "");
  if (t === "") return null;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}
