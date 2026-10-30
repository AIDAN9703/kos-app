import { format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { localDate, type LocalDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";

/**
 * Who can captain a trip boat, for the captain picker (rule 12.2, PORTALS
 * 6.1 i): free, licensed captains first; one on another trip at that time,
 * or without a license through the trip, greyed with the reason. These are
 * the checks assignCaptain makes under the captain's lock (captain-checks.ts),
 * so a captain this calls free isn't refused, short of a race. Pure.
 */

/** Another trip ending this close before, or starting this close after, gets a note. */
export const NEAR_HOURS = 3;

const HOUR_MS = 3_600_000;

/** An active captain, as the picker reads them. */
export interface CaptainFacts {
  userId: string;
  name: string;
  email: string;
  licenseExpiry: Date | null;
  maxPassengers: number | null;
}

/** One of a captain's trip boats on a trip that holds its dates (Quoted, Reserved, Confirmed). */
export interface CaptainTrip {
  captainUserId: string;
  tripBoatId: string;
  tripNumber: number;
  startsAt: Date;
  endsAt: Date;
}

/** The trip boat that needs a captain. */
export interface CaptainSlot {
  tripBoatId: string;
  startsAt: Date;
  endsAt: Date;
  guestCount: number;
  /** The trip's zone: the license is checked by local date, and times are worded in it. */
  timezone: string;
  /** Today in that zone, so a license reads "ended" or "ends". */
  today: LocalDate;
}

export type CaptainFit =
  /**
   * Pickable. `note`: a trip of theirs close before or after this one.
   * `warning`: over their passenger limit (assigning asks first).
   */
  | { status: "free"; note: string | null; warning: string | null }
  /** On another trip at the same time. */
  | { status: "busy"; reason: string }
  /** No license expiry on file, or it runs out before the trip ends. */
  | { status: "unlicensed"; reason: string };

export interface CaptainChoice {
  userId: string;
  name: string;
  email: string;
  fit: CaptainFit;
}

/** The two ranges overlap, ends exclusive (the same test as findCaptainClashes). */
function overlaps(a: { startsAt: Date; endsAt: Date }, b: { startsAt: Date; endsAt: Date }) {
  return a.startsAt < b.endsAt && a.endsAt > b.startsAt;
}

/** "Oct 30", or "Oct 30, 2025" in another year than today's. */
function dayLabel(d: LocalDate, today: LocalDate): string {
  return format(parseISO(d), d.slice(0, 4) === today.slice(0, 4) ? "MMM d" : "MMM d, yyyy");
}

/** "Ends Oct 30" or "Ended Oct 2": the license runs out before the trip's last day. */
function licenseProblem(expiry: Date | null, slot: CaptainSlot): string | null {
  if (expiry === null) return "No license expiry on file";
  // The last moment on the water: a trip ending at midnight ends on the day before.
  const lastMoment =
    slot.endsAt > slot.startsAt ? new Date(slot.endsAt.getTime() - 1) : slot.startsAt;
  const ends = localDate(expiry, slot.timezone);
  if (ends >= localDate(lastMoment, slot.timezone)) return null;
  return `License ${ends < slot.today ? "ended" : "ends"} ${dayLabel(ends, slot.today)}`;
}

/** "1:00 PM", or "Sat 11:30 PM" on another day than the slot's start. */
function clock(at: Date, slot: CaptainSlot): string {
  const sameDay = localDate(at, slot.timezone) === localDate(slot.startsAt, slot.timezone);
  return formatInTimeZone(at, slot.timezone, sameDay ? "h:mm a" : "EEE h:mm a");
}

/** "KOS-1047", "KOS-1047 and KOS-1050", "KOS-1047, KOS-1050 and KOS-1052". */
function refList(trips: readonly CaptainTrip[]): string {
  const refs = [...new Set(trips.map((t) => formatTripRef(t.tripNumber)))];
  return refs.length === 1 ? refs[0]! : `${refs.slice(0, -1).join(", ")} and ${refs.at(-1)}`;
}

/**
 * How this captain fits this slot, given their trips around it (any of
 * theirs; other captains' are ignored). A license problem is named first: it
 * rules them out whatever else is on.
 */
export function captainFit(
  captain: CaptainFacts,
  slot: CaptainSlot,
  trips: readonly CaptainTrip[]
): CaptainFit {
  const license = licenseProblem(captain.licenseExpiry, slot);
  if (license) return { status: "unlicensed", reason: license };

  const theirs = trips
    .filter((t) => t.captainUserId === captain.userId && t.tripBoatId !== slot.tripBoatId)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const clashes = theirs.filter((t) => overlaps(t, slot));
  if (clashes.length === 1) {
    const [c] = clashes;
    return {
      status: "busy",
      // No spaces around the dash, as the picker writes the boat's own time (formatBoatWhen).
      reason: `On ${refList(clashes)} · ${clock(c!.startsAt, slot)}–${clock(c!.endsAt, slot)}`,
    };
  }
  if (clashes.length > 1) return { status: "busy", reason: `On ${refList(clashes)}` };

  const near = HOUR_MS * NEAR_HOURS;
  const before = theirs.filter(
    (t) => t.endsAt <= slot.startsAt && slot.startsAt.getTime() - t.endsAt.getTime() <= near
  );
  const after = theirs.filter(
    (t) => t.startsAt >= slot.endsAt && t.startsAt.getTime() - slot.endsAt.getTime() <= near
  );
  const notes = [
    ...before.slice(-1).map((t) => `${formatTripRef(t.tripNumber)} ends ${clock(t.endsAt, slot)}`),
    ...after
      .slice(0, 1)
      .map((t) => `${formatTripRef(t.tripNumber)} starts ${clock(t.startsAt, slot)}`),
  ];
  const warning =
    captain.maxPassengers !== null && captain.maxPassengers < slot.guestCount
      ? `Takes up to ${captain.maxPassengers} guests`
      : null;
  return { status: "free", note: notes.length > 0 ? notes.join(" · ") : null, warning };
}

/** Free with nothing to ask first, then free with a warning, then busy, then unlicensed. */
function rank(fit: CaptainFit): number {
  if (fit.status === "free") return fit.warning ? 1 : 0;
  return fit.status === "busy" ? 2 : 3;
}

/**
 * The picker's list: every captain but the one already on the boat, each
 * with how they fit, free ones first and by name within each group.
 */
export function captainChoices(
  captains: readonly CaptainFacts[],
  slot: CaptainSlot,
  trips: readonly CaptainTrip[],
  o: { except?: string | null } = {}
): CaptainChoice[] {
  return captains
    .filter((c) => c.userId !== o.except)
    .map((c) => ({
      userId: c.userId,
      name: c.name,
      email: c.email,
      fit: captainFit(c, slot, trips),
    }))
    .sort(
      (a, b) =>
        rank(a.fit) - rank(b.fit) ||
        a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
        a.userId.localeCompare(b.userId)
    );
}

/** The window of trips the picker reads: the slot, widened by NEAR_HOURS each side. */
export function nearWindow(slot: { startsAt: Date; endsAt: Date }): { from: Date; to: Date } {
  const near = HOUR_MS * NEAR_HOURS;
  return {
    from: new Date(slot.startsAt.getTime() - near),
    to: new Date(slot.endsAt.getTime() + near),
  };
}

/** Search: every word of the text is in the name or the email, case and accents aside. */
export function matchesCaptain(c: { name: string; email: string }, text: string): boolean {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const hay = fold(`${c.name} ${c.email}`);
  return fold(text)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}
