import { format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { dayWords } from "@/features/trips/components/shared/when-words";
import type { MyTripCard, MyTripSummary } from "@/features/trips/my-trips.types";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import type { LocalDate } from "@/shared/domain/local-time";
import { formatCents } from "@/shared/money/cents";
import type { ChipTone } from "./components/Chip";
import type { AccountUser, ProfileCompletionItem, ProfileOverview } from "./profile.types";

/**
 * Customer-facing words and colours for a trip. The stages (Requested →
 * Quoted → Reserved → Confirmed → Completed, or Lost / Cancelled) are staff
 * language; this file says what a guest needs to know, paired with the
 * semantic tone tokens from globals.css. No raw palette colours here.
 */

type StatusTrip = Pick<MyTripSummary, "stage" | "balanceCents"> & {
  /** The balance is past its due date: said before anything else. */
  overdue?: boolean;
};

/** The trip's status in a guest's words, and its chip's tone. One vocabulary for every screen. */
export function tripStatus(trip: StatusTrip): { label: string; tone: ChipTone } {
  if (trip.overdue) return { label: "Balance overdue", tone: "destructive" };
  switch (trip.stage) {
    case "REQUESTED":
      return { label: "Request sent", tone: "neutral" };
    case "QUOTED":
      return { label: "Ready to book", tone: "accent" };
    case "RESERVED":
      return trip.balanceCents > 0
        ? { label: "Reserved", tone: "info" }
        : { label: "Paid in full", tone: "success" };
    case "CONFIRMED":
      return { label: "Confirmed", tone: "success" };
    case "COMPLETED":
      return { label: "Completed", tone: "info" };
    case "LOST":
      return { label: "Closed", tone: "muted" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "muted" };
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

/** "Thu, Nov 12", with the year when it isn't this year's (dayWords), on the boat's clock. */
export function tripDay(
  trip: { startsAt: Date | null; timezone: string | null },
  now: Date = new Date()
): string {
  if (!trip.startsAt) return "Date to be confirmed";
  return dayWords(trip.startsAt, trip.timezone ?? FALLBACK_TIMEZONE, now);
}

/** "Thu, Nov 12 · 6:00 AM–10:00 AM" on the boat's clock: what a trip card says about when. */
export function tripWhen(trip: {
  startsAt: Date | null;
  endsAt: Date | null;
  timezone: string | null;
}): string {
  if (!trip.startsAt) return "Date to be confirmed";
  const zone = trip.timezone ?? FALLBACK_TIMEZONE;
  if (!trip.endsAt) return formatInTimeZone(trip.startsAt, zone, "EEE, MMM d · h:mm a");
  return formatBoatWhen(trip.startsAt, trip.endsAt, zone, { tight: true });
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

type MoneyTrip = Pick<MyTripCard, "stage" | "balanceCents" | "dueDate" | "payNow"> & {
  overdue?: boolean;
};

/**
 * What a trip card says about money, under its hairline: what reserving
 * takes, or the balance and when it's due ("$519.95 was due Nov 5" once
 * overdue, said in red). Null when nothing is owed or there's no price yet.
 */
export function moneyWords(trip: MoneyTrip): { text: string; overdue: boolean } | null {
  if (trip.stage === "QUOTED") {
    return trip.payNow
      ? { text: `Pay ${formatCents(trip.payNow.amountCents)} to reserve your date`, overdue: false }
      : null;
  }
  if ((trip.stage !== "RESERVED" && trip.stage !== "CONFIRMED") || trip.balanceCents <= 0) {
    return null;
  }
  const amount = formatCents(trip.balanceCents);
  if (trip.overdue) {
    return {
      text: trip.dueDate ? `${amount} was due ${dueDateLabel(trip.dueDate)}` : `${amount} overdue`,
      overdue: true,
    };
  }
  return {
    text: trip.dueDate
      ? `${amount} due ${dueDateLabel(trip.dueDate)}`
      : `${amount} due before your trip`,
    overdue: false,
  };
}

/** "Total $1,039.90 · $519.95 paid": the card's price line; empty before there's a price. */
export function totalWords(trip: Pick<MyTripCard, "totalCents" | "paidCents">): string {
  if (trip.totalCents <= 0) return "";
  const paid = trip.paidCents > 0 ? ` · ${formatCents(trip.paidCents)} paid` : "";
  return `Total ${formatCents(trip.totalCents)}${paid}`;
}

/** Where a trip's Pay button goes: the trip's price card. */
export function payHref(tripId: string): string {
  return `${myTripHref(tripId)}#pay`;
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

/** The first booked trip (reserved or confirmed) with its date set, of `upcoming` (soonest first). */
export function firstBooked(upcoming: MyTripCard[]): MyTripCard | null {
  return (
    upcoming.find(
      (t) => (t.stage === "RESERVED" || t.stage === "CONFIRMED") && t.startsAt !== null
    ) ?? null
  );
}

/** Closed before it happened: the guest's history lists these on their own. */
export function isClosedTrip(trip: Pick<MyTripSummary, "stage">): boolean {
  return trip.stage === "LOST" || trip.stage === "CANCELLED";
}

/** Pure: everything the overview page shows, from the trip list. */
export function buildOverview(trips: MyTripCard[], now: Date = new Date()): ProfileOverview {
  const { upcoming, past } = splitTrips(trips, now);

  // The next booked trip leads, else whatever comes soonest (a request, a quote).
  const nextTrip = firstBooked(upcoming) ?? upcoming[0] ?? null;
  const completed = past.filter((t) => t.stage === "COMPLETED");

  return {
    nextTrip,
    moreUpcoming: upcoming.filter((t) => t.tripId !== nextTrip?.tripId),
    // The next trip asks for its own payment on its card.
    attention: upcoming.filter(
      (t) =>
        t.tripId !== nextTrip?.tripId && t.canPay && (t.stage === "QUOTED" || t.balanceCents > 0)
    ),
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
