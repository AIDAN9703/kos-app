import {
  isMonth,
  monthDays,
  monthOf,
  shiftMonth,
  type LocalDate,
  type LocalMonth,
} from "./local-time";
import { monthWords } from "./when-words";

/**
 * The span a finance figure covers: a month, a year or all time, as the Financials link
 * carries it ("2026-11", "2026", "all"). Pure.
 */

export type PeriodPick =
  | { kind: "month"; month: LocalMonth }
  | { kind: "year"; year: number }
  | { kind: "all" };

/** Its days, half-open: from up to (not including) before. An end left out is unbounded. */
export interface Period {
  from?: LocalDate;
  before?: LocalDate;
}

/** "2026-11", "2026" or "all"; anything else is this month on the team's calendar. */
export function parsePeriod(raw: string | null, today: LocalDate): PeriodPick {
  if (raw === "all") return { kind: "all" };
  if (raw && /^[1-9]\d{3}$/.test(raw)) return { kind: "year", year: Number(raw) };
  return { kind: "month", month: isMonth(raw) ? raw : monthOf(today) };
}

/** As the link carries it: parsePeriod's way back. */
export function periodParam(p: PeriodPick): string {
  switch (p.kind) {
    case "month":
      return p.month;
    case "year":
      return String(p.year);
    case "all":
      return "all";
  }
}

/** The period a chart bar or breakdown row stands for: "2026-11" a month, "2026" a year. */
export function slotPeriod(key: string): PeriodPick {
  return key.length === 7 ? { kind: "month", month: key } : { kind: "year", year: Number(key) };
}

export function periodRange(p: PeriodPick): Period {
  switch (p.kind) {
    case "month": {
      const { first, next } = monthDays(p.month);
      return { from: first, before: next };
    }
    case "year":
      return { from: `${p.year}-01-01`, before: `${p.year + 1}-01-01` };
    case "all":
      return {};
  }
}

/** "November 2026", "2026", "All time". */
export function periodWords(p: PeriodPick): string {
  switch (p.kind) {
    case "month":
      return monthWords(p.month);
    case "year":
      return String(p.year);
    case "all":
      return "All time";
  }
}

/** A heading for the period: "Booked in November 2026", "Booked in 2026", "Booked, all time". */
export function periodPhrase(lead: string, p: PeriodPick): string {
  return p.kind === "all" ? `${lead}, all time` : `${lead} in ${periodWords(p)}`;
}

/** The month or year before or after; all time has none. */
export function shiftPeriod(p: PeriodPick, by: -1 | 1): PeriodPick | null {
  switch (p.kind) {
    case "month":
      return { kind: "month", month: shiftMonth(p.month, by) };
    case "year":
      return { kind: "year", year: p.year + by };
    case "all":
      return null;
  }
}
