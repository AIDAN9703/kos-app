import { format, parse } from "date-fns";
import type { LocalDate } from "@/shared/domain/local-time";

/** Dates as the commission screens and history say them. */

/** "2026-11-08" → "Sun Nov 8". */
export function dayWords(day: LocalDate): string {
  return format(parse(day, "yyyy-MM-dd", new Date()), "EEE MMM d");
}

/** "2026-11-08" → "Nov 8". */
export function shortDayWords(day: LocalDate): string {
  return format(parse(day, "yyyy-MM-dd", new Date()), "MMM d");
}

/** "2026-10" → "October". */
export function monthName(month: string): string {
  return format(parse(month, "yyyy-MM", new Date()), "MMMM");
}

/** "2026-10" → "October 2026". */
export function monthWords(month: string): string {
  return format(parse(month, "yyyy-MM", new Date()), "MMMM yyyy");
}

/** "2026-10" and a step → "2026-09" or "2026-11". */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + by;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** A "YYYY-MM" from a link, or null. */
export function parseMonth(raw: unknown): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null;
}
