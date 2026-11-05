/**
 * A trip's or a lead's timeline for a broker (rule 13.4): another broker who
 * had it before a super admin moved it reads "another broker", in event
 * summaries ("Assigned to Coast Charters"), notes, and as who acted. Pure.
 */

interface Line {
  summary: string;
  content: string | null;
  actorName: string | null;
}

const ANOTHER_BROKER = "another broker";

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `names`: each other broker's login name, email and record name. */
export function hideOtherBrokers<T extends Line>(
  items: readonly T[],
  names: readonly string[]
): T[] {
  const list = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 3))].sort(
    (a, b) => b.length - a.length
  );
  if (list.length === 0) return [...items];
  const pattern = new RegExp(`(?<![\\w@.])(?:${list.map(escape).join("|")})(?![\\w@])`, "gi");
  const scrub = (text: string) => text.replace(pattern, ANOTHER_BROKER);
  const lower = new Set(list.map((n) => n.toLowerCase()));
  return items.map((i) => {
    const summary = scrub(i.summary);
    return {
      ...i,
      summary: summary.startsWith(ANOTHER_BROKER) ? `A${summary.slice(1)}` : summary,
      content: i.content === null ? null : scrub(i.content),
      actorName:
        i.actorName !== null && lower.has(i.actorName.trim().toLowerCase())
          ? "Another broker"
          : i.actorName,
    };
  });
}
