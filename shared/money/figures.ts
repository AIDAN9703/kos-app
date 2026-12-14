import { localDate, type LocalDate } from "@/shared/domain/local-time";
import { sailsAt, tripSpan } from "@/shared/domain/trip-dates";
import { keptCents } from "./paid";
import { isFleetTrip, tripEconomics, type TripEconomics } from "./revenue";
import { moneyStanding, type MoneyStanding } from "./trip-money";
import type { Cents, TripMoneyFacts } from "./types";

/** Bump when a stored figure would come out differently for the same facts (a rule changed, a field was added). */
export const FIGURES_VERSION = 1;

/** What trip_figures keeps for one trip. Every field is worked out here and nowhere else. */
export interface TripFigures extends MoneyStanding, TripEconomics {
  keptCents: Cents;
  isFleet: boolean;
  /** The first start and the last end of the boats still on the trip. */
  firstStartAt: Date | null;
  lastEndAt: Date | null;
  /** Reports' day, in `timezone`. */
  sailsOn: LocalDate | null;
  timezone: string;
}

/**
 * The stored row for a trip, from its facts and its time zone (the one input the facts don't
 * carry). No clock and no broker rate: a trip with no commission row counts no commission.
 * Nothing is added up or rounded here; every amount is a rule's.
 */
export function figuresFor(facts: TripMoneyFacts, timezone: string): TripFigures {
  const span = tripSpan(facts.boats);
  const sails = sailsAt(facts.boats);
  return {
    ...moneyStanding(facts),
    ...tripEconomics(facts),
    keptCents: keptCents(facts),
    isFleet: isFleetTrip(facts),
    firstStartAt: span?.firstStartAt ?? null,
    lastEndAt: span?.lastEndAt ?? null,
    sailsOn: sails ? localDate(sails, timezone) : null,
    timezone,
  };
}

const same = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;

/** The fields of `fresh` that differ from `stored` (dates by time, the rest by ===). Null stored = every field. */
export function differingFigures(
  stored: TripFigures | null,
  fresh: TripFigures
): (keyof TripFigures)[] {
  const fields = Object.keys(fresh) as (keyof TripFigures)[];
  return stored === null ? fields : fields.filter((k) => !same(stored[k], fresh[k]));
}
