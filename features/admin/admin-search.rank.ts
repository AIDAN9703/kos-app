import { parseTripRef } from "@/shared/domain/trip-ref";
import { balanceIsClearing } from "@/shared/money/schedule";
import {
  ADMIN_SEARCH_KINDS,
  type AdminSearchHit,
  type AdminSearchKind,
} from "@/features/admin/admin-search.types";

/**
 * The command bar's search, as rules: what a query means (a trip number, an
 * amount), one hit per person, and the order hits are shown in. Pure, so the
 * door and the tests share it.
 */

/** The biggest amount the bar treats as money: $9,999,999.99. A phone number is longer. */
const MAX_AMOUNT_DIGITS = 7;

/**
 * The query as an amount in cents, or null when it isn't one.
 * "1850", "1,850", "$1,850.00" and "1850.5" are amounts; "KOS-1850", "18,50"
 * and a phone number aren't.
 */
export function parseAmountCents(text: string): number | null {
  const raw = text.trim().replace(/^\$\s*/, "");
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) return null;
  const dollars = match[1].replace(/,/g, "");
  if (dollars.replace(/^0+/, "").length > MAX_AMOUNT_DIGITS) return null;
  const cents = Number(dollars) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

/** The query as a trip number: "KOS-1051", "kos 1051", or 4 to 9 digits (as the board's search). */
export function parseTripNumber(text: string): number | null {
  const trimmed = text.trim().replace(/^#/, "");
  return parseTripRef(trimmed) ?? (/^\d{4,9}$/.test(trimmed) ? Number(trimmed) : null);
}

/**
 * The amount to look trips up by (the money scan reads many trips' money,
 * so only a query that's meant as money runs it), or null:
 * - Written as money ("$2,140", "2,140", "2140.00"): always.
 * - Bare digits: 3 or more, and not a trip number that exists ("1051" is
 *   KOS-1051 when there is one, "2140" is an amount when there isn't).
 * "12", a phone number or "KOS-1051" never are.
 */
export function searchAmountCents(query: string, tripNumberFound: boolean): number | null {
  const cents = parseAmountCents(query);
  if (cents === null) return null;
  const text = query.trim();
  if (/[$,.]/.test(text)) return cents;
  if (text.length < 3) return null;
  return parseTripNumber(text) !== null && tripNumberFound ? null : cents;
}

/**
 * Which of a trip's amounts the query is, in the order staff most likely mean
 * it. `clearing` is a balance of that amount a bank payment on its way
 * covers (balanceIsClearing): the trip isn't waiting for that money.
 */
export type TripAmountMatch = "balance" | "clearing" | "deposit" | "total";

export function tripAmountMatch(
  money: {
    totalCents: number;
    paidCents: number;
    balanceCents: number;
    clearingCents: number;
    depositCents: number;
  },
  cents: number
): TripAmountMatch | null {
  if (money.balanceCents > 0 && money.balanceCents === cents) {
    return balanceIsClearing(money) ? "clearing" : "balance";
  }
  // A deposit is what a trip asks for before anything is paid.
  if (money.paidCents <= 0 && money.depositCents > 0 && money.depositCents === cents)
    return "deposit";
  if (money.totalCents > 0 && money.totalCents === cents) return "total";
  return null;
}

/** The ids a person can be found by. A customer linked to a login is one person. */
interface PersonLinks {
  customerId: string | null;
  userId: string | null;
  brokerId: string | null;
}

/**
 * The one id a person's page goes by (PORTALS 3.4): the customer id when
 * there is one, otherwise the login's user id, otherwise the broker id.
 */
export function canonicalPersonId(p: PersonLinks): string | null {
  return p.customerId ?? p.userId ?? p.brokerId ?? null;
}

/** One row per person, in the order given: a later row for someone already listed is dropped. */
export function mergePeople<T extends PersonLinks>(
  rows: readonly T[]
): (T & { personId: string })[] {
  const seen = new Set<string>();
  const out: (T & { personId: string })[] = [];
  for (const row of rows) {
    const personId = canonicalPersonId(row);
    if (!personId || seen.has(personId)) continue;
    seen.add(personId);
    out.push({ ...row, personId });
  }
  return out;
}

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const words = (text: string) =>
  normalize(text)
    .split(/[\s·,;:@./()-]+/)
    .filter(Boolean);

/**
 * How well a hit answers the query, higher first:
 * - 100 the trip's own number
 * - 90 an amount the trip owes or was paid
 * - 80 the title is the query
 * - 60 the title starts with it, or every word of it starts a word of the title
 * - 40 anything else the server found (an email, a phone, a boat on the trip)
 * - 20 someone who is only on the mailing list, however well they match: with
 *   thousands of them, one would share a guest's name in most searches
 */
export function hitScore(
  query: string,
  hit: Pick<AdminSearchHit, "match" | "title" | "listOnly">
): number {
  if (hit.listOnly) return 20;
  if (hit.match === "number") return 100;
  if (hit.match === "amount") return 90;
  const q = normalize(query);
  const title = normalize(hit.title);
  if (q === "") return 40;
  if (title === q) return 80;
  const titleWords = words(hit.title);
  const queryWords = words(query);
  if (
    title.startsWith(q) ||
    (queryWords.length > 0 && queryWords.every((w) => titleWords.some((t) => t.startsWith(w))))
  ) {
    return 60;
  }
  return 40;
}

/**
 * The hits in the order the bar shows them:
 * - each record once (the better of its matches)
 * - grouped by kind, best first within a group, at most `perKind` each
 * - groups ordered by their best hit; on a tie, trips, leads, people, owners, boats
 */
export function rankHits(
  query: string,
  hits: readonly AdminSearchHit[],
  perKind = 5
): AdminSearchHit[] {
  const best = new Map<string, { hit: AdminSearchHit; score: number; order: number }>();
  hits.forEach((hit, order) => {
    const key = `${hit.kind}:${hit.id}`;
    const score = hitScore(query, hit);
    const known = best.get(key);
    if (!known || score > known.score) best.set(key, { hit, score, order: known?.order ?? order });
  });

  const groups = new Map<
    AdminSearchKind,
    { hit: AdminSearchHit; score: number; order: number }[]
  >();
  for (const entry of best.values()) {
    const list = groups.get(entry.hit.kind) ?? [];
    list.push(entry);
    groups.set(entry.hit.kind, list);
  }

  return [...groups.entries()]
    .map(([kind, list]) => {
      const sorted = list
        .sort((a, b) => b.score - a.score || a.order - b.order)
        .slice(0, Math.max(1, perKind));
      return { kind, entries: sorted, top: sorted[0]?.score ?? 0 };
    })
    .sort(
      (a, b) =>
        b.top - a.top || ADMIN_SEARCH_KINDS.indexOf(a.kind) - ADMIN_SEARCH_KINDS.indexOf(b.kind)
    )
    .flatMap((group) => group.entries.map((e) => e.hit));
}

/** Ranked hits as runs of one kind, for the bar's group headings. */
export function groupHits(
  hits: readonly AdminSearchHit[]
): { kind: AdminSearchKind; hits: AdminSearchHit[] }[] {
  const out: { kind: AdminSearchKind; hits: AdminSearchHit[] }[] = [];
  for (const hit of hits) {
    const last = out.at(-1);
    if (last && last.kind === hit.kind) last.hits.push(hit);
    else out.push({ kind: hit.kind, hits: [hit] });
  }
  return out;
}
