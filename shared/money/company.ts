import { monthOf, type LocalDate, type LocalMonth } from "@/shared/domain/local-time";
import type { Period } from "@/shared/domain/period";
import {
  COMPANY_CATEGORIES,
  type CompanyCategory,
  type CompanyEntryKind,
} from "@/shared/domain/values";
import { assertCents, sumCents } from "./cents";
import type { Cents } from "./types";

/**
 * Money not tied to a trip (other income, overhead) and the company take, added up over a
 * period. Dated entries arrive as SQL sums; a monthly amount counts whole in each month from
 * its first, including the current one, and never in a month that hasn't begun. No proration.
 */

/** "2026-11" as a count of months, so a span is a subtraction. */
const monthIndex = (m: LocalMonth) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;

/** The first month whose 1st falls on or after the day. */
const firstMonthFrom = (d: LocalDate) => monthIndex(monthOf(d)) + (d.endsWith("-01") ? 0 : 1);

/** How many months of the period a monthly amount counts in. `thisMonth` is "YYYY-MM" on the team's calendar. */
export function monthsCounted(
  r: { startsOn: LocalDate; endsOn: LocalDate | null },
  period: Period,
  thisMonth: LocalMonth
): number {
  const first = Math.max(
    firstMonthFrom(r.startsOn),
    period.from ? firstMonthFrom(period.from) : -Infinity
  );
  const end = Math.min(
    monthIndex(thisMonth) + 1,
    r.endsOn ? firstMonthFrom(r.endsOn) : Infinity,
    period.before ? firstMonthFrom(period.before) : Infinity
  );
  return Math.max(0, end - first);
}

export interface CompanyLine {
  kind: CompanyEntryKind;
  category: CompanyCategory;
  cents: Cents;
}

export interface CompanyFigures {
  income: CompanyLine[];
  incomeCents: Cents;
  overhead: CompanyLine[];
  overheadCents: Cents;
  takeCents: Cents;
}

/**
 * Other income, overhead and the company take for a period: KOS net from trips, plus other
 * income, less overhead. `entrySums` are SQL sums of company_entry by kind and category;
 * `recurring` is every company_recurring row. One line per category, in the categories'
 * order, none at zero.
 */
export function companyFigures(i: {
  kosNetCents: Cents;
  entrySums: CompanyLine[];
  recurring: (CompanyLine & { startsOn: LocalDate; endsOn: LocalDate | null })[];
  period: Period;
  thisMonth: LocalMonth;
}): CompanyFigures {
  const totals = new Map<string, Cents>();
  const add = (l: CompanyLine) => {
    const key = `${l.kind} ${l.category}`;
    totals.set(key, assertCents((totals.get(key) ?? 0) + l.cents));
  };
  i.entrySums.forEach(add);
  for (const r of i.recurring) {
    add({ ...r, cents: assertCents(r.cents * monthsCounted(r, i.period, i.thisMonth)) });
  }

  const lines = (kind: CompanyEntryKind): CompanyLine[] =>
    (COMPANY_CATEGORIES[kind] as readonly CompanyCategory[])
      .map((category) => ({ kind, category, cents: totals.get(`${kind} ${category}`) ?? 0 }))
      .filter((l) => l.cents !== 0);
  const income = lines("INCOME");
  const overhead = lines("EXPENSE");
  const incomeCents = sumCents(income.map((l) => l.cents));
  const overheadCents = sumCents(overhead.map((l) => l.cents));
  return {
    income,
    incomeCents,
    overhead,
    overheadCents,
    takeCents: assertCents(i.kosNetCents + incomeCents - overheadCents),
  };
}
