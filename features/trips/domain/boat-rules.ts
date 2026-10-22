import { addDays, localDate, minutesAfterLocalMidnight } from "@/shared/domain/local-time";
import type { RegionId } from "@/shared/domain/values";
import type { RuleViolation } from "@/shared/lib/errors";
import { charterFromRates, tripLength } from "@/shared/money/rates";
import type { RateFact } from "@/shared/money/types";

/** What the booking rules read about one boat (getBoatRuleFacts). */
export interface BoatRuleFacts {
  boatId: string;
  name: string;
  active: boolean;
  regionId: RegionId | null;
  timezone: string;
  capacity: number;
  minRentalHours: number | null;
  advanceNoticeHours: number | null;
  /** Minutes after local midnight; both null = no limit. */
  operatingStartMinute: number | null;
  operatingEndMinute: number | null;
  insuranceExpiry: Date | null;
  instantBook: boolean;
  turnaroundMinutes: number;
  ownerAccountId: string;
  ownerIsHouse: boolean;
  markupPercent: number;
  cleaningFeeCents: number | null;
  rates: RateFact[];
}

/**
 * The codes checkBoatWindow returns (ARCHITECTURE 5.4). IMPORTED_CLASH is the
 * one 5.4 code it can't see: imported events are checked by holdTripDates.
 */
export type BoatWindowCode =
  | "BAD_RANGE"
  | "IN_PAST"
  | "INACTIVE"
  | "NO_REGION"
  | "REGION_MISMATCH"
  | "OVER_CAPACITY"
  | "INSURANCE_EXPIRED"
  | "BELOW_MIN_HOURS"
  | "OUTSIDE_HOURS"
  | "INSIDE_NOTICE"
  | "NOT_INSTANT_BOOK"
  | "NO_RATE"
  | "NO_OWNER_NET";

const HOUR_MS = 3_600_000;

/** 540 → "9:00 AM", 0 and 1440 → "midnight", 720 → "noon". */
function clock(minutes: number): string {
  if (minutes % 1440 === 0) return "midnight";
  if (minutes === 720) return "noon";
  const h = Math.floor(minutes / 60);
  const m = String(minutes % 60).padStart(2, "0");
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "AM" : "PM"}`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * Is the trip inside the boat's operating hours, on the boat's wall clock?
 * A trip under a day must start and end within one local day's hours (ending
 * at midnight counts as that day's 1440). A trip of a day or more lives aboard
 * overnight, so only its start and end are checked: it must start while the
 * boat is open (before closing) and end while it's open (after opening). For a
 * trip within one day, that's the same as starting at or after opening and
 * ending by closing.
 */
function insideOperatingHours(
  boat: BoatRuleFacts,
  startsAt: Date,
  endsAt: Date,
  open: number,
  close: number
): boolean {
  const tz = boat.timezone;
  const startMinute = minutesAfterLocalMidnight(startsAt, tz);
  const startDay = localDate(startsAt, tz);
  let endMinute = minutesAfterLocalMidnight(endsAt, tz);
  let endDay = localDate(endsAt, tz);
  if (endMinute === 0 && endDay > startDay) {
    endMinute = 1440;
    endDay = addDays(endDay, -1);
  }
  const underADay = endsAt.getTime() - startsAt.getTime() < 24 * HOUR_MS;
  if (underADay && endDay !== startDay) return open === 0 && close === 1440;
  return startMinute >= open && startMinute < close && endMinute > open && endMinute <= close;
}

/**
 * The server's booking rules for one boat and time (rules 3.5–3.7), run on
 * every create, change, quote and Instant Book. In guest mode every broken
 * rule is hard. Staff may book outside the boat's minimum hours, operating
 * hours and notice period with a warning. The Instant Book codes are checked
 * only for a guest booking instantly. A bad range skips the checks that need
 * a length.
 */
export function checkBoatWindow(i: {
  boat: BoatRuleFacts;
  tripRegionId: RegionId | null;
  startsAt: Date;
  endsAt: Date;
  guestCount: number;
  now: Date;
  mode: "guest" | "staff";
  instantBook: boolean;
}): RuleViolation[] {
  const { boat, startsAt, endsAt, now } = i;
  const guest = i.mode === "guest";
  const out: RuleViolation[] = [];
  const add = (code: BoatWindowCode, message: string, hard = true) =>
    out.push({ code, message, hard });

  const validRange =
    !Number.isNaN(startsAt.getTime()) &&
    !Number.isNaN(endsAt.getTime()) &&
    endsAt.getTime() > startsAt.getTime();
  if (!validRange) add("BAD_RANGE", "The trip has to end after it starts.");
  if (startsAt.getTime() < now.getTime()) add("IN_PAST", "That time has already passed.");
  if (!boat.active) add("INACTIVE", `${boat.name} isn't taking bookings.`);
  if (boat.regionId === null) add("NO_REGION", `${boat.name} has no region yet.`);
  if (boat.regionId !== null && i.tripRegionId !== null && boat.regionId !== i.tripRegionId) {
    add("REGION_MISMATCH", `${boat.name} is in a different region from the rest of this trip.`);
  }
  if (i.guestCount > boat.capacity) {
    add("OVER_CAPACITY", `${boat.name} takes up to ${plural(boat.capacity, "guest")}.`);
  }
  if (boat.insuranceExpiry !== null && boat.insuranceExpiry.getTime() < now.getTime()) {
    add("INSURANCE_EXPIRED", `${boat.name}'s insurance has expired.`);
  }

  if (validRange) {
    const { hours } = tripLength(startsAt, endsAt);
    if (boat.minRentalHours !== null && hours < boat.minRentalHours) {
      add(
        "BELOW_MIN_HOURS",
        `${boat.name} books for at least ${plural(boat.minRentalHours, "hour")}.`,
        guest
      );
    }
    const open = boat.operatingStartMinute;
    const close = boat.operatingEndMinute;
    if (
      open !== null &&
      close !== null &&
      !insideOperatingHours(boat, startsAt, endsAt, open, close)
    ) {
      add("OUTSIDE_HOURS", `${boat.name} runs from ${clock(open)} to ${clock(close)}.`, guest);
    }
  }
  if (
    boat.advanceNoticeHours !== null &&
    startsAt.getTime() - now.getTime() < boat.advanceNoticeHours * HOUR_MS
  ) {
    add(
      "INSIDE_NOTICE",
      `${boat.name} has to be booked at least ${plural(boat.advanceNoticeHours, "hour")} ahead.`,
      guest
    );
  }

  if (guest && i.instantBook) {
    if (!boat.instantBook) {
      add("NOT_INSTANT_BOOK", `${boat.name} can't be booked instantly. Send a request instead.`);
    }
    if (validRange) {
      const charter = charterFromRates(boat.rates, startsAt, endsAt);
      if (charter === null) {
        add("NO_RATE", `${boat.name} has no price for a trip of this length.`);
      } else if (!boat.ownerIsHouse && charter.ownerNetPerUnitCents === null) {
        add("NO_OWNER_NET", `${boat.name} can't be booked instantly yet. Send a request instead.`);
      }
    }
  }
  return out;
}
