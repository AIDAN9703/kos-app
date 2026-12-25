import type { LocalDate } from "@/shared/domain/local-time";

/**
 * The boat page's own rules (PORTALS 9.8), pure: which month its calendar
 * shows, what's left before the boat can go live, and how its insurance
 * stands.
 */

const DAY_MS = 86_400_000;

/**
 * The calendar's month from `?month=2026-11`, as its first day. Anything
 * else (missing, malformed, a month that doesn't exist, more than five years
 * from today) is this month on the boat's clock.
 */
export function boatPageMonth(raw: unknown, today: LocalDate): LocalDate {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})$/.exec(value.trim()) : null;
  if (match) {
    const month = Number(match[2]);
    const years = Math.abs(Number(match[1]) - Number(today.slice(0, 4)));
    if (month >= 1 && month <= 12 && years <= 5) return `${match[1]}-${match[2]}-01`;
  }
  return `${today.slice(0, 7)}-01`;
}

/** "2026-11" for links, from a month's first day. */
export function monthParam(first: LocalDate): string {
  return first.slice(0, 7);
}

/** The boat page's calendar at the month of a day: where a block or an imported event opens. */
export function boatCalendarHref(boatId: string, day: LocalDate): string {
  return `/admin/boats/${boatId}?month=${monthParam(day)}#calendar`;
}

const PHOTOS_TO_GO_LIVE = 5;

export type GoLiveStep = "photos" | "rate" | "region" | "location" | "insurance";

export interface GoLiveItem {
  step: GoLiveStep;
  done: boolean;
  label: string;
}

/**
 * What a hidden boat needs before it goes live (PORTALS 9.8, "To go live"):
 * at least 5 photos, a bookable rate with the owner's net (any bookable rate
 * on a KOS fleet boat, which has no net), a region, where it leaves from, and
 * insurance that hasn't ended.
 */
export function goLiveSteps(
  boat: {
    photoCount: number;
    ownerIsHouse: boolean;
    /** `hasOwnerNet` says a net is there when the viewer can't see it (BoatRateRow). */
    rates: readonly { isActive: boolean; ownerNetCents: number | null; hasOwnerNet?: boolean }[];
    regionId: string | null;
    locationLabel: string | null;
    insuranceExpiry: Date | null;
  },
  now: Date
): GoLiveItem[] {
  const photos = boat.photoCount >= PHOTOS_TO_GO_LIVE;
  const insurance = insuranceState(boat.insuranceExpiry, now);
  return [
    {
      step: "photos",
      done: photos,
      label: photos
        ? `${boat.photoCount} photos`
        : `At least ${PHOTOS_TO_GO_LIVE} photos (${boat.photoCount} now)`,
    },
    {
      step: "rate",
      done: boat.rates.some(
        (r) => r.isActive && (boat.ownerIsHouse || (r.hasOwnerNet ?? r.ownerNetCents !== null))
      ),
      label: boat.ownerIsHouse ? "A rate guests can book" : "A rate with the owner's net",
    },
    { step: "region", done: boat.regionId !== null, label: "A region" },
    { step: "location", done: Boolean(boat.locationLabel?.trim()), label: "Where it leaves from" },
    {
      step: "insurance",
      done: insurance === "ok" || insurance === "soon",
      label: "Insurance that hasn't ended",
    },
  ];
}

/** Insurance ending within this many days shows amber. */
const INSURANCE_WARN_DAYS = 45;

export type InsuranceState = "none" | "ok" | "soon" | "ended";

/** No date; fine; ending within 45 days (amber); or ended (red, trips can't be booked). */
export function insuranceState(expiry: Date | null, now: Date): InsuranceState {
  if (!expiry) return "none";
  const left = expiry.getTime() - now.getTime();
  if (left <= 0) return "ended";
  return left <= INSURANCE_WARN_DAYS * DAY_MS ? "soon" : "ok";
}

/** "8 AM", "8:30 PM", "noon", "midnight", from minutes after local midnight (1440 is the end of the day). */
export function clockLabel(minute: number): string {
  if (minute === 0 || minute === 1440) return "midnight";
  if (minute === 720) return "noon";
  const h = Math.floor(minute / 60) % 24;
  const m = minute % 60;
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/** The hours trips may run: "8 AM–9 PM", or "Any time" with no limits. */
export function hoursLabel(startMinute: number | null, endMinute: number | null): string {
  if (startMinute === null || endMinute === null) return "Any time";
  return `${clockLabel(startMinute)}–${clockLabel(endMinute)}`;
}

/** "1 hour", "24 hours". */
export function hoursText(hours: number): string {
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

/** A turnaround: "None", "45 min", "1 hour", "1 h 30 min", "2 hours". */
export function minutesText(minutes: number): string {
  if (minutes === 0) return "None";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? hoursText(h) : `${h} h ${m} min`;
}
