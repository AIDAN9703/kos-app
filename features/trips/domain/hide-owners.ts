import { HIDDEN_OWNER, ownerShortName } from "@/features/owner-accounts/domain/owner-name";

/**
 * A trip's timeline for a viewer who may not know its owners (PORTALS 5.1:
 * outside brokers read "the owner"). Event summaries were written with the
 * owner's name ("Bayview said yes by link"), so each owner's full and short
 * name becomes "the owner"; a message to an owner reads "Email to the owner";
 * and an owner's own answer is signed "Owner". A short name that is also a
 * boat on the trip is left alone, so "Kismet swapped for Lady Grey" keeps its
 * boats. Pure.
 */

interface Line {
  kind: "event" | "message";
  type: string;
  summary: string;
  content: string | null;
  actorName: string | null;
  actorKind?: string;
}

/** The text as a literal inside a RegExp. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function capital(s: string): string {
  return s.startsWith(HIDDEN_OWNER) ? `T${s.slice(1)}` : s;
}

export function hideOwnerNames<T extends Line>(
  items: readonly T[],
  owners: readonly string[],
  boatNames: readonly string[]
): T[] {
  const boats = new Set(boatNames.map((b) => b.trim().toLowerCase()));
  const names = [
    ...new Set(owners.flatMap((o) => [o.trim(), ownerShortName(o)]).filter((n) => n.length >= 3)),
  ]
    .filter((n) => !boats.has(n.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  const pattern = names.length > 0 ? new RegExp(`\\b(?:${names.map(escapeRegExp).join("|")})(?:'s)?\\b`, "gi") : null;
  const scrub = (text: string) =>
    pattern ? text.replace(pattern, (m) => (m.toLowerCase().endsWith("'s") ? `${HIDDEN_OWNER}'s` : HIDDEN_OWNER)) : text;

  return items.map((i) => {
    let summary = i.summary;
    if (i.kind === "message" && i.type.startsWith("owner.")) {
      summary = summary.replace(/^(Email|Text) to [^:]+:/, `$1 to ${HIDDEN_OWNER}:`);
    }
    return {
      ...i,
      summary: capital(scrub(summary)),
      content: i.content === null ? null : scrub(i.content),
      actorName: i.actorKind === "OWNER" ? "Owner" : i.actorName,
    };
  });
}
