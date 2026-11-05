import { format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import type { MyTripCard, MyTripSummary } from "@/features/trips/my-trips.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type {
  AccountUser,
  AttentionItem,
  ProfileCompletionItem,
  ProfileOverview,
} from "./profile.types";

/**
 * Customer-facing words and colours for a trip. The stages (Requested →
 * Quoted → Reserved → Confirmed → Completed, or Lost / Cancelled) are staff
 * language; this file says what a guest needs to know, paired with the
 * semantic tone tokens from globals.css. No raw palette colours here.
 */

/** Shown when a trip has no boat photo. */
export const TRIP_FALLBACK_IMAGE = "/images/herooption22.jpg";

export type TripTone = "neutral" | "accent" | "warning" | "success" | "muted" | "destructive";

export const TRIP_TONE_CLASSES: Record<TripTone, string> = {
  neutral: "bg-muted text-slate-700",
  accent: "bg-gold-soft text-gold-deep",
  warning: "bg-warning-soft text-warning",
  success: "bg-success-soft text-success",
  muted: "bg-muted text-muted-foreground",
  destructive: "bg-destructive-soft text-destructive",
};

type StatusTrip = Pick<MyTripSummary, "stage" | "balanceCents" | "totalCents" | "paymentStatus">;

/** The trip's status in a guest's words. */
export function tripStatus(trip: StatusTrip): { label: string; tone: TripTone } {
  switch (trip.stage) {
    case "REQUESTED":
      return { label: "Request sent", tone: "neutral" };
    case "QUOTED":
      return { label: "Ready to book", tone: "accent" };
    case "RESERVED":
      return trip.balanceCents > 0
        ? { label: "Reserved", tone: "warning" }
        : { label: "Paid in full", tone: "accent" };
    case "CONFIRMED":
      return { label: "Confirmed", tone: "success" };
    case "COMPLETED":
      return { label: "Completed", tone: "muted" };
    case "LOST":
      return { label: "Closed", tone: "muted" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "destructive" };
  }
}

/** A trip that hasn't happened and isn't closed. */
function isUpcoming(trip: MyTripCard, now: Date = new Date()): boolean {
  if (trip.stage === "COMPLETED" || trip.stage === "LOST" || trip.stage === "CANCELLED") {
    return false;
  }
  return trip.startsAt === null || (trip.endsAt ?? trip.startsAt) >= now;
}

/** A time with no zone yet (a boat without a region) reads on Miami's clock. */
const FALLBACK_TIMEZONE = "America/New_York";

/** "Sat, Oct 4, 2026" on the boat's clock, or a placeholder. */
export function tripDate(trip: { startsAt: Date | null; timezone: string | null }): string {
  return trip.startsAt
    ? formatInTimeZone(trip.startsAt, trip.timezone ?? FALLBACK_TIMEZONE, "EEE, MMM d, yyyy")
    : "Date to be confirmed";
}

/** "10:00 AM – 2:00 PM EDT" on the boat's clock; empty when undated. */
export function tripTimeRange(trip: {
  startsAt: Date | null;
  endsAt: Date | null;
  timezone: string | null;
}): string {
  if (!trip.startsAt) return "";
  const zone = trip.timezone ?? FALLBACK_TIMEZONE;
  const start = formatInTimeZone(trip.startsAt, zone, "h:mm a");
  if (!trip.endsAt) return formatInTimeZone(trip.startsAt, zone, "h:mm a zzz");
  return `${start} – ${formatInTimeZone(trip.endsAt, zone, "h:mm a zzz")}`;
}

/** "Oct 24" for a due date. */
export function dueDateLabel(d: LocalDate): string {
  return format(parseISO(d), "MMM d");
}

/** "Today", "Tomorrow", "In 9 days": the countdown the trip cards lead with. */
export function relativeDeparture(
  trip: Pick<MyTripSummary, "startsAt">,
  now: Date = new Date()
): string | null {
  if (!trip.startsAt) return null;
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(trip.startsAt) - startOfDay(now)) / 864e5);
  if (days < 0) return null;
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days < 14) return `In ${days} days`;
  if (days < 60) return `In ${Math.round(days / 7)} weeks`;
  return `In ${Math.round(days / 30)} months`;
}

export function tripDurationHours(trip: Pick<MyTripCard, "startsAt" | "endsAt">): number | null {
  if (!trip.startsAt || !trip.endsAt) return null;
  return Math.round((trip.endsAt.getTime() - trip.startsAt.getTime()) / 36e5);
}

export function guestsLabel(guests: number | null): string {
  const n = guests ?? 1;
  return `${n} guest${n === 1 ? "" : "s"}`;
}

/** The trip's page. */
export function myTripHref(tripId: string): string {
  return `/profile/trips/${tripId}`;
}

/** Soonest first for what's ahead, newest first for history. */
export function splitTrips(trips: MyTripCard[], now: Date = new Date()) {
  const upcoming = trips
    .filter((t) => isUpcoming(t, now))
    .sort((a, b) => (a.startsAt?.getTime() ?? Infinity) - (b.startsAt?.getTime() ?? Infinity));
  const past = trips
    .filter((t) => !isUpcoming(t, now))
    .sort((a, b) => (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0));
  return { upcoming, past };
}

/** Pure: everything the overview page shows, from the trip list. */
export function buildOverview(trips: MyTripCard[], now: Date = new Date()): ProfileOverview {
  const { upcoming, past } = splitTrips(trips, now);

  const attention: AttentionItem[] = [];
  for (const trip of upcoming) {
    if (!trip.canPay) continue;
    if (trip.stage === "QUOTED") attention.push({ kind: "pay_to_book", trip });
    else if (trip.balanceCents > 0) attention.push({ kind: "balance", trip });
  }

  const nextTrip =
    upcoming.find(
      (t) => (t.stage === "RESERVED" || t.stage === "CONFIRMED") && t.startsAt !== null
    ) ?? null;
  const completed = past.filter((t) => t.stage === "COMPLETED");

  return {
    nextTrip,
    moreUpcoming: upcoming.filter((t) => t.tripId !== nextTrip?.tripId),
    attention,
    stats: {
      tripsCompleted: completed.length,
      hoursOnWater: completed.reduce((sum, t) => sum + (tripDurationHours(t) ?? 0), 0),
      guestsHosted: completed.reduce((sum, t) => sum + (t.guestCount ?? 0), 0),
      boatsSailed: new Set(completed.map((t) => t.boatId).filter(Boolean)).size,
    },
  };
}

/** The account details that make a profile feel finished, in display order. */
export function profileCompletion(
  account: Pick<AccountUser, "profileImage" | "phoneNumber" | "city" | "bio">
): ProfileCompletionItem[] {
  return [
    {
      key: "photo",
      label: "Add a profile photo",
      done: Boolean(account.profileImage),
      href: "/profile/settings#photo",
    },
    {
      key: "phone",
      label: "Add a phone number",
      done: Boolean(account.phoneNumber),
      href: "/profile/settings#personal",
    },
    {
      key: "city",
      label: "Add your home city",
      done: Boolean(account.city),
      href: "/profile/settings#personal",
    },
    {
      key: "bio",
      label: "Tell the crew about you",
      done: Boolean(account.bio),
      href: "/profile/settings#personal",
    },
  ];
}
