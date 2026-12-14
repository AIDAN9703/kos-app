import { format, parse } from "date-fns";
import type { LocalDate } from "@/shared/domain/local-time";
import { formatCents } from "@/shared/money/cents";

/** Dates and sums as the commission screens and history say them. */

/**
 * What's owed, split as the broker's Earnings and the Broker panel say it:
 * "$120.00 locked · $80.00 estimate", or "Nothing owed right now".
 */
export function owedWords(totals: { owedCents: number; estimateCents: number }): string {
  return (
    [
      totals.owedCents > 0 ? `${formatCents(totals.owedCents)} locked` : null,
      totals.estimateCents > 0 ? `${formatCents(totals.estimateCents)} estimate` : null,
    ]
      .filter(Boolean)
      .join(" · ") || "Nothing owed right now"
  );
}

/** "2026-11-08" → "Sun Nov 8". */
export function dayWords(day: LocalDate): string {
  return format(parse(day, "yyyy-MM-dd", new Date()), "EEE MMM d");
}
