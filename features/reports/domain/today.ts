import { addDays, localDate, type LocalDate } from "@/shared/domain/local-time";
import type { TripStage } from "@/shared/domain/values";
import { shortDayWords, timeRange } from "@/shared/domain/when-words";
import { awayZone, withZoneIfAway } from "@/shared/domain/zone";
import { formatCents } from "@/shared/money";
import { ownerOkDue } from "./needs-you";

/**
 * Upcoming trips (PORTALS 9.1), pure and client-safe: each departure with
 * its readiness in words (owner, captain, money), grouped by the day it
 * sails where it sails. Rows sort by the moment they leave, so a time on a
 * clock that isn't the team's names its zone. The money words carry amounts
 * only when the door says so (`amounts`: the viewer sees the economics and
 * has money shown); otherwise they are words alone, and no amount leaves the
 * server.
 */

/** One boat leaving on a booked trip. */
export interface DepartureFacts {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  stage: TripStage;
  boatName: string;
  /** The boat's main photo; null without one. */
  boatImage: string | null;
  startsAt: Date;
  endsAt: Date;
  /** Where the guests board; null when nobody set it. */
  pickupLocation: string | null;
  timezone: string;
  guestCount: number;
  customerName: string;
  ownerIsHouse: boolean;
  ownerOk: boolean;
  captainName: string | null;
  /** What the guest still owes (trip_figures); null until the trip's figures are worked out. */
  balanceCents: number | null;
  overdue: boolean;
  /** A bank payment still clearing covers the balance (balanceIsClearing). */
  clearing: boolean;
}

/** What a chip is about: Upcoming's tabs count a trip by its owner, captain and money chips. */
export type ChipKind = "owner" | "captain" | "money" | "status";

/** A readiness chip: what it is about, its words, and whether something is missing (amber). */
export interface ReadinessChip {
  kind: ChipKind;
  label: string;
  missing: boolean;
}

export interface DepartureRow {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  /** "6:00 PM", where it sails; "6:00 PM CST" where the clock isn't the team's. */
  time: string;
  /** "10:00 AM–2:00 PM", where it sails; "10:00 AM–2:00 PM CST" where the clock isn't the team's. */
  timeRange: string;
  boatName: string;
  /** The boat's main photo; null without one. */
  image: string | null;
  customerName: string;
  guests: string;
  /** "Bayside Marina"; null when nobody set it. */
  pickup: string | null;
  /** Out on the water right now (today's rows between their start and end). */
  underway: boolean;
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
 * Owner OK or Waiting on owner; Capt. or No captain; the money: Paid, $X
 * overdue, $X due, or Not calculated yet (never $0 for money not worked
 * out). Without `amounts` the money reads Paid, Balance due, Balance overdue
 * or Not calculated yet, and no amount is formatted at all. A balance a bank
 * payment covers reads Payment clearing either way, as the Trips list says
 * it, and never as missing: there is nothing to chase. A KOS fleet boat
 * reads "KOS fleet", and "KOS fleet, no OK" (amber) once Needs you asks for
 * it (ownerOkDue): a booked trip whose owner nobody has called yet. The page
 * and Needs you say the same thing.
 */
export function readinessChips(
  d: Pick<
    DepartureFacts,
    | "stage"
    | "startsAt"
    | "ownerIsHouse"
    | "ownerOk"
    | "captainName"
    | "balanceCents"
    | "overdue"
    | "clearing"
  >,
  now: Date,
  { amounts }: { amounts: boolean }
): ReadinessChip[] {
  const fleetOkDue =
    d.ownerIsHouse &&
    !d.ownerOk &&
    ownerOkDue({ stage: d.stage, isHouse: true, startsAt: d.startsAt }, now);
  const owner: ReadinessChip = d.ownerIsHouse
    ? { kind: "owner", label: fleetOkDue ? "KOS fleet, no OK" : "KOS fleet", missing: fleetOkDue }
    : { kind: "owner", label: d.ownerOk ? "Owner OK" : "Waiting on owner", missing: !d.ownerOk };
  const captain: ReadinessChip = d.captainName
    ? { kind: "captain", label: `Capt. ${d.captainName}`, missing: false }
    : { kind: "captain", label: "No captain", missing: true };
  return [owner, captain, moneyChip(d, amounts)];
}

/** The money chip: the balance in whole dollars with `amounts`, in words without. */
function moneyChip(
  d: Pick<DepartureFacts, "balanceCents" | "overdue" | "clearing">,
  amounts: boolean
): ReadinessChip {
  const chip = (label: string, missing = false): ReadinessChip => ({
    kind: "money",
    label,
    missing,
  });
  if (d.balanceCents === null) return chip("Not calculated yet");
  if (d.balanceCents <= 0) return chip("Paid");
  // The guest has paid and the bank is moving it: not due, and nothing to chase.
  if (d.clearing) return chip("Payment clearing");
  if (!amounts) return d.overdue ? chip("Balance overdue", true) : chip("Balance due");
  const whole = formatCents(Math.round(d.balanceCents / 100) * 100, { showZeroCents: false });
  return d.overdue ? chip(`${whole} overdue`, true) : chip(`${whole} due`);
}

/** Out on the water: started, not yet back. */
export function underway(startsAt: Date, endsAt: Date, now: Date): boolean {
  return startsAt.getTime() <= now.getTime() && now.getTime() < endsAt.getTime();
}

/**
 * The departures from today over `days` days, by the local day each sails
 * (today counted where the trip is), soonest first. `amounts`: whether the
 * money chips may name the balance (readinessChips).
 */
export function departureDays(
  rows: readonly DepartureFacts[],
  now: Date,
  days: number,
  { amounts }: { amounts: boolean }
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
    const away = awayZone(d.startsAt, d.timezone) ?? awayZone(d.endsAt, d.timezone);
    entry.rows.push({
      tripBoatId: d.tripBoatId,
      tripId: d.tripId,
      tripRef: d.tripRef,
      time: withZoneIfAway(d.startsAt, d.timezone, "h:mm a"),
      timeRange: `${timeRange(d.startsAt, d.endsAt, d.timezone)}${away ? ` ${away}` : ""}`,
      boatName: d.boatName,
      image: d.boatImage,
      customerName: d.customerName,
      guests: `${d.guestCount} guest${d.guestCount === 1 ? "" : "s"}`,
      pickup: d.pickupLocation,
      underway: day === today && underway(d.startsAt, d.endsAt, now),
      chips: readinessChips(d, now, { amounts }),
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

/** "Fri 6:00 PM": the next boat to leave, naming the zone when its clock isn't the team's. */
export function nextDepartureLabel(rows: readonly DepartureFacts[], now: Date): string | null {
  const next = [...rows]
    .filter((d) => d.startsAt.getTime() > now.getTime())
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  return next ? withZoneIfAway(next.startsAt, next.timezone, "EEE h:mm a") : null;
}
