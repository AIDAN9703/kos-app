/**
 * How a Needs attention line reads in the assistant's answers: its label
 * split into the kind and what it's about, and how far its moment is from
 * now. Pure and client-safe. (Today's Needs you has its own words, in
 * features/reports/domain/needs-you.ts.)
 */

/** "Balance overdue: Maria Lopez, KOS-1042" → kind "Balance overdue", subject "Maria Lopez, KOS-1042". */
export function splitAttentionLabel(label: string): { kind: string; subject: string } {
  const at = label.indexOf(": ");
  if (at === -1) return { kind: label, subject: "" };
  return { kind: label.slice(0, at), subject: label.slice(at + 2) };
}

/** "in 3h", "2d ago", "now": how far the line's moment is from now. */
export function relativeTo(at: Date, now: Date): string {
  const diff = at.getTime() - now.getTime();
  const minutes = Math.round(Math.abs(diff) / 60_000);
  if (minutes < 1) return "now";
  const span =
    minutes < 60 ? `${minutes}m` : minutes < 48 * 60 ? `${Math.round(minutes / 60)}h` : `${Math.round(minutes / 1440)}d`;
  return diff > 0 ? `in ${span}` : `${span} ago`;
}
