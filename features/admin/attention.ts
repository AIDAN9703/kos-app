/**
 * How far a Needs you row's moment is from now, in the assistant's answers.
 * Pure and client-safe. (the bell's Needs you has its own words, in
 * features/reports/domain/needs-you.ts.)
 */

/** "in 3h", "2d ago", "now": how far the line's moment is from now. */
export function relativeTo(at: Date, now: Date): string {
  const diff = at.getTime() - now.getTime();
  const minutes = Math.round(Math.abs(diff) / 60_000);
  if (minutes < 1) return "now";
  const span =
    minutes < 60 ? `${minutes}m` : minutes < 48 * 60 ? `${Math.round(minutes / 60)}h` : `${Math.round(minutes / 1440)}d`;
  return diff > 0 ? `in ${span}` : `${span} ago`;
}
