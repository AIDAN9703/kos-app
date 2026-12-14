import { formatInTimeZone } from "date-fns-tz";
import { addDays, localDate, type LocalDate } from "@/shared/domain/local-time";
import type { TripStage } from "@/shared/domain/values";
import { shortDayWords } from "@/shared/domain/when-words";
import { formatCents } from "@/shared/money";
import { ownerOkDue } from "./needs-you";

/**
 * Upcoming trips (PORTALS 9.1), pure and client-safe: each departure with
 * its readiness in words (owner, captain, money), grouped by the day it
 * sails where it sails.
 */

/** One boat leaving on a booked trip. */
export interface DepartureFacts {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  stage: TripStage;
  boatName: string;
  startsAt: Date;
  timezone: string;
  guestCount: number;
  customerName: string;
  ownerIsHouse: boolean;
  ownerOk: boolean;
  captainName: string | null;
  /** What the guest still owes (trip_figures); null until the trip's figures are worked out. */
  balanceCents: number | null;
  overdue: boolean;
}

/** A readiness chip: its words, and whether something is missing (amber). */
export interface ReadinessChip {
  label: string;
  missing: boolean;
}

export interface DepartureRow {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  /** "6:00 PM", where it sails. */
  time: string;
  boatName: string;
  customerName: string;
  guests: string;
  chips: ReadinessChip[];
}

export interface DepartureDay {
  /** "YYYY-MM-DD", where the first boat of the day sails. */
  date: LocalDate;
  /** "Fri, Nov 6". */
  label: string;
  rows: DepartureRow[];
}

/**
 * Owner OK or Waiting on owner; Capt. or No captain; Paid, $X overdue, $X
 * due, or Not calculated yet (never $0 for money not worked out). A KOS
 * fleet boat reads "KOS fleet", and "KOS fleet, no OK" (amber) once Needs
 * you asks for it (ownerOkDue): a booked trip whose owner nobody
 * has called yet. The page and Needs you say the same thing.
 */
export function readinessChips(
  d: Pick<
    DepartureFacts,
    "stage" | "startsAt" | "ownerIsHouse" | "ownerOk" | "captainName" | "balanceCents" | "overdue"
  >,
  now: Date
): ReadinessChip[] {
  const fleetOkDue =
    d.ownerIsHouse &&
    !d.ownerOk &&
    ownerOkDue({ stage: d.stage, isHouse: true, startsAt: d.startsAt }, now);
  const owner: ReadinessChip = d.ownerIsHouse
    ? { label: fleetOkDue ? "KOS fleet, no OK" : "KOS fleet", missing: fleetOkDue }
    : { label: d.ownerOk ? "Owner OK" : "Waiting on owner", missing: !d.ownerOk };
  const captain: ReadinessChip = d.captainName
    ? { label: `Capt. ${d.captainName}`, missing: false }
    : { label: "No captain", missing: true };
  const whole = (c: number) => formatCents(Math.round(c / 100) * 100, { showZeroCents: false });
  const money: ReadinessChip =
    d.balanceCents === null
      ? { label: "Not calculated yet", missing: false }
      : d.balanceCents <= 0
        ? { label: "Paid", missing: false }
        : d.overdue
          ? { label: `${whole(d.balanceCents)} overdue`, missing: true }
          : { label: `${whole(d.balanceCents)} due`, missing: false };
  return [owner, captain, money];
}

/**
 * The departures from today over `days` days, by the local day each sails
 * (today counted where the trip is), soonest first.
 */
export function departureDays(
  rows: readonly DepartureFacts[],
  now: Date,
  days: number
): DepartureDay[] {
  const byDay = new Map<LocalDate, { label: string; rows: (DepartureRow & { at: number })[] }>();
  for (const d of [...rows].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
    const today = localDate(now, d.timezone);
    const day = localDate(d.startsAt, d.timezone);
    if (day < today || day > addDays(today, days - 1)) continue;
    const entry = byDay.get(day) ?? {
      label: shortDayWords(day),
      rows: [],
    };
    entry.rows.push({
      tripBoatId: d.tripBoatId,
      tripId: d.tripId,
      tripRef: d.tripRef,
      time: formatInTimeZone(d.startsAt, d.timezone, "h:mm a"),
      boatName: d.boatName,
      customerName: d.customerName,
      guests: `${d.guestCount} guest${d.guestCount === 1 ? "" : "s"}`,
      chips: readinessChips(d, now),
      at: d.startsAt.getTime(),
    });
    byDay.set(day, entry);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, e]) => ({
      date,
      label: e.label,
      rows: e.rows.sort((a, b) => a.at - b.at).map(({ at: _at, ...r }) => r),
    }));
}

/** "Fri 6:00 PM": the next boat to leave. */
export function nextDepartureLabel(rows: readonly DepartureFacts[], now: Date): string | null {
  const next = [...rows]
    .filter((d) => d.startsAt.getTime() > now.getTime())
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  return next ? formatInTimeZone(next.startsAt, next.timezone, "EEE h:mm a") : null;
}
