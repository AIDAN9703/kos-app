import { formatInTimeZone } from "date-fns-tz";
import { dueDateLabel } from "@/features/profile/trip-presentation";
import { localDate } from "@/shared/domain/local-time";
import { timeRange } from "@/shared/domain/when-words";
import { withZone, zoneLabel } from "@/shared/domain/zone";
import { lengthWords } from "@/features/trips/domain/money-card-facts";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import type { CheckoutOption } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { balanceIsClearing } from "@/shared/money/schedule";
import { payNowOf } from "@/shared/money/trip-money";

/**
 * The guest trip page's words: where the trip stands (a headline and one
 * sentence), what happens next (the timeline), the one next action, and the
 * day, time and place as the cards say them. Pure: the page passes `now`.
 */

type Trip = MyTripVM;
type Boat = MyTripVM["boats"][number];

const HOUR_MS = 3_600_000;

/** The trip's details (the dock, the captain) are emailed this long before it starts. */
const DETAILS_BEFORE_MS = 48 * HOUR_MS;

/** "6:00 AM–10:00 AM EST · 4 hours": a boat's time with its zone and length. */
export function boatTimeWords(boat: Pick<Boat, "startsAt" | "endsAt">, timezone: string): string {
  const time = `${timeRange(boat.startsAt, boat.endsAt, timezone)} ${zoneLabel(boat.endsAt, timezone)}`;
  const length = lengthWords(boat.startsAt, boat.endsAt);
  return length ? `${time} · ${length}` : time;
}

/** "Thu, Nov 12 · 6:00 AM EST": when the trip starts. */
function startWords(startsAt: Date, timezone: string): string {
  return withZone(startsAt, timezone, "EEE, MMM d · h:mm a");
}

/** "Tue, Nov 10": the day the dock and captain details are emailed. */
export function detailsByWords(startsAt: Date, timezone: string): string {
  return formatInTimeZone(new Date(startsAt.getTime() - DETAILS_BEFORE_MS), timezone, "EEE, MMM d");
}

/** The details email has gone out: the trip starts within 48 hours. */
export function detailsSent(startsAt: Date, now: Date): boolean {
  return now.getTime() >= startsAt.getTime() - DETAILS_BEFORE_MS;
}

/** The trip starts today on the boat's clock. */
function isTripDay(trip: Pick<Trip, "startsAt" | "timezone">, now: Date): boolean {
  return (
    trip.startsAt !== null &&
    localDate(trip.startsAt, trip.timezone) === localDate(now, trip.timezone)
  );
}

/** Where to meet: the trip's pickup, else the boat's dock; null until one is set. */
export function meetingPlace(boat: Pick<Boat, "pickupLocation" | "dockInfo">): string | null {
  return boat.pickupLocation?.trim() || boat.dockInfo?.trim() || null;
}

/** Google Maps to the pickup, else the boat's area; null with neither. */
export function directionsUrl(boat: Pick<Boat, "pickupLocation" | "locationLabel">): string | null {
  const query = boat.pickupLocation?.trim() || boat.locationLabel?.trim();
  return query
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
    : null;
}

/** Booked and still ahead (a completed trip has its own words). */
const isBooked = (trip: Pick<Trip, "stage">) =>
  trip.stage === "RESERVED" || trip.stage === "CONFIRMED";

/** Where the trip stands: a headline and one sentence that never repeats it. */
export function guestStatus(trip: Trip, now: Date): { headline: string; body: string } {
  const { money, timezone } = trip;
  if (trip.inCheckout) {
    if (!trip.canPay) {
      return {
        headline: "Finish paying",
        body: "This booking isn't paid yet. If you left checkout, nothing was charged and the time is released within the hour.",
      };
    }
    const until = trip.holdExpiresAt
      ? ` until ${withZone(trip.holdExpiresAt, timezone, "h:mm a")}`
      : "";
    return {
      headline: "Finish paying",
      body: `This booking isn't paid yet. Your time is held${until} while you finish paying.`,
    };
  }
  switch (trip.stage) {
    case "REQUESTED":
      return {
        headline: "Request sent",
        body: "We're checking the date with the boat. We'll email you a link to pay, usually within 24 hours. Nothing is charged until then.",
      };
    case "QUOTED": {
      // A boat's owner said no: staff offer another boat before anything is paid.
      if (trip.payLock) {
        return {
          headline: "The boat can't make this date",
          body: "We're finding you options and will be in touch.",
        };
      }
      if (money.clearingCents > 0) {
        return {
          headline: "Your bank payment is clearing",
          body: "Your date is held while it clears, which can take a few days.",
        };
      }
      const held = trip.holdExpiresAt
        ? ` Your date is held until ${withZone(trip.holdExpiresAt, timezone, "MMM d, h:mm a")}.`
        : "";
      const deposit = money.options.find((o) => o.option === "DEPOSIT");
      if (deposit) {
        return {
          headline: "Ready to book",
          body: `Pay the deposit of ${formatCents(deposit.amountCents)} to reserve your date.${held}`,
        };
      }
      const full = money.options.find((o) => o.option === "FULL");
      if (full) {
        return {
          headline: "Ready to book",
          body: `Pay ${formatCents(full.amountCents)} to reserve your date.${held}`,
        };
      }
      return { headline: "We're updating your price", body: "We'll email you when it's ready." };
    }
    case "RESERVED":
    case "CONFIRMED": {
      const balance = formatCents(money.balanceCents);
      if (trip.overdue) {
        const was = money.dueDate ? ` was due ${dueDateLabel(money.dueDate)}` : " is overdue";
        return {
          headline: "Your balance is overdue",
          body: `The balance of ${balance}${was}. Pay it now to keep your trip.`,
        };
      }
      if (trip.startsAt && isTripDay(trip, now)) {
        const place = trip.boats[0] ? meetingPlace(trip.boats[0]) : null;
        const at = withZone(trip.startsAt, timezone, "h:mm a");
        return {
          headline: "Today's the day",
          body: `Your trip starts at ${at}${place ? ` at ${place}` : ""}.`,
        };
      }
      if (balanceIsClearing(money)) {
        return {
          headline: "Your bank payment is clearing",
          body: `Your date is reserved. The balance of ${balance} is on its way, which can take a few days.`,
        };
      }
      if (money.balanceCents > 0) {
        const due = money.dueDate ? dueDateLabel(money.dueDate) : "before the trip";
        // Confirmed only once KOS has confirmed with the boat (Luke's B21).
        return trip.stage === "RESERVED"
          ? {
              headline: "Your date is reserved",
              body: `We're confirming it with the boat. The balance of ${balance} is due ${due}.`,
            }
          : { headline: "You're booked", body: `The balance of ${balance} is due ${due}.` };
      }
      if (trip.stage === "RESERVED") {
        return {
          headline: "Your date is reserved",
          body: "It's paid in full. We'll confirm your boat and captain before the trip.",
        };
      }
      return {
        headline: "You're all set",
        body:
          trip.startsAt && !detailsSent(trip.startsAt, now)
            ? `We'll send your dock and captain details by ${detailsByWords(trip.startsAt, timezone)}.`
            : "Your dock and captain details are in your email.",
      };
    }
    case "COMPLETED":
      return {
        headline: "Thanks for sailing with KOS Yachts",
        // A balance a bank payment covers is on its way, not open.
        body: balanceIsClearing(money)
          ? "Your bank payment is clearing, which can take a few days."
          : money.balanceCents > 0
            ? `A balance of ${formatCents(money.balanceCents)} is still open.`
            : "We hope you had a great day on the water.",
      };
    case "CANCELLED":
      return {
        headline: "Trip cancelled",
        body: trip.closed
          ? `This trip was cancelled on ${formatInTimeZone(trip.closed.at, timezone, "MMM d, yyyy")}. Any refund shows under Payments.`
          : "This trip was cancelled. Any refund shows under Payments.",
      };
    case "LOST":
      return {
        headline: "Request closed",
        body: "Message us and we'll find you another date or boat.",
      };
  }
}

/** The status card's one primary action: pay, get directions on the day, or book again. */
export function primaryAction(
  trip: Trip,
  now: Date
): { label: string; href: string; external?: boolean } | null {
  const pay = trip.canPay ? payNowOf(trip.money.options) : null;
  if (pay) return { label: `Pay ${formatCents(pay.amountCents)}`, href: "#pay" };
  const first = trip.boats[0];
  if (!first) return null;
  if (isBooked(trip) && isTripDay(trip, now)) {
    const href = directionsUrl(first);
    return href ? { label: "Get directions", href, external: true } : null;
  }
  if (trip.stage === "COMPLETED") return { label: "Book again", href: `/boats/${first.boatId}` };
  return null;
}

export interface TimelineStep {
  label: string;
  detail: string | null;
  state: "done" | "current" | "late" | "next";
}

/**
 * What happens next, step by step: from the request to the trip day, or,
 * once booked, from the reserved date to the trip day. None on a closed or
 * completed trip, or while it's still in checkout.
 */
export function guestTimeline(trip: Trip, now: Date): TimelineStep[] {
  const { money, timezone } = trip;
  if (trip.inCheckout) return [];
  const start = trip.startsAt;
  const tripDay = {
    label: "Trip day",
    detail: start ? startWords(start, timezone) : null,
    done: false,
  };
  let steps: { label: string; detail: string | null; done: boolean; late?: boolean }[];

  if (trip.stage === "REQUESTED" || trip.stage === "QUOTED") {
    // A price the guest can pay, unless a boat's owner said no to the date.
    const priced = trip.stage === "QUOTED" && !trip.payLock;
    const deposit = money.options.find((o) => o.option === "DEPOSIT");
    const full = money.options.find((o) => o.option === "FULL");
    steps = [
      { label: "Request sent", detail: null, done: true },
      {
        label: "Price and date confirmed",
        detail: priced ? null : "Usually within 24 hours",
        done: priced,
      },
      {
        label: "Reserve your date",
        detail: deposit
          ? `Pay the deposit of ${formatCents(deposit.amountCents)}`
          : full
            ? `Pay ${formatCents(full.amountCents)}`
            : money.clearingCents > 0
              ? "Your bank payment is clearing"
              : null,
        done: false,
      },
      { label: "Boat and captain confirmed", detail: null, done: false },
      tripDay,
    ];
  } else if (isBooked(trip)) {
    const firstPaid = trip.payments.find((p) => p.receivedAt !== null);
    // Paid in full at once: there was never a balance to pay.
    const noBalance =
      trip.payments.length > 0 && (trip.payments[0]?.amountCents ?? 0) >= money.totalCents;
    const balance = formatCents(money.balanceCents);
    const due = money.dueDate ? dueDateLabel(money.dueDate) : null;
    const captain = trip.boats[0]?.captain ?? null;
    const confirmed = trip.stage === "CONFIRMED";
    const place = trip.boats.some((b) => meetingPlace(b) !== null);
    steps = [
      {
        label: "Date reserved",
        detail: firstPaid?.receivedAt
          ? `${noBalance ? "Paid" : "Deposit paid"} ${formatInTimeZone(firstPaid.receivedAt, timezone, "MMM d")}`
          : null,
        done: true,
      },
      ...(noBalance
        ? []
        : [
            {
              label: "Balance paid",
              detail:
                money.balanceCents === 0
                  ? "Paid in full"
                  : balanceIsClearing(money)
                    ? "Your bank payment is clearing"
                    : trip.overdue && due
                      ? `${balance} was due ${due}`
                      : `${balance} due ${due ?? "before your trip"}`,
              done: money.balanceCents === 0,
              late: trip.overdue,
            },
          ]),
      {
        label: "Boat and captain confirmed",
        detail: confirmed
          ? captain?.firstName
            ? `Captain ${captain.firstName}`
            : null
          : "Before your trip",
        done: confirmed,
      },
      {
        label: "Dock details",
        detail:
          place || !start || detailsSent(start, now)
            ? null
            : `By ${detailsByWords(start, timezone)}`,
        done: place || (start !== null && detailsSent(start, now)),
      },
      tripDay,
    ];
  } else {
    return [];
  }

  // The first step not done is where the trip stands (late when overdue); the rest come next.
  let reached = false;
  return steps.map(({ label, detail, done, late }) => {
    if (done) return { label, detail, state: "done" };
    if (late) {
      reached = true;
      return { label, detail, state: "late" };
    }
    if (reached) return { label, detail, state: "next" };
    reached = true;
    return { label, detail, state: "current" };
  });
}

/** The phone's bar along the bottom of the trip page; null when it has nothing to offer. */
export type TripBar =
  | {
      kind: "pay";
      amountCents: number;
      /** Grey: the trip's status says when it's overdue. */
      note: string | null;
      /** Pay now opens checkout itself for this option (one option, a verified email, the terms agreed). */
      option: CheckoutOption | null;
    }
  | {
      kind: "upcoming";
      when: string | null;
      countdown: string | null;
      messagesHref: string;
      directionsHref: string | null;
    }
  | { kind: "completed"; bookHref: string };

/**
 * What the bar says: the amount and Pay now while something can be paid,
 * then the start with Messages (and Directions once the place is known),
 * then Book again. None on a closed trip or one still in checkout.
 */
export function tripBar(
  trip: Trip,
  i: { emailVerified: boolean; countdown: string | null }
): TripBar | null {
  if (trip.inCheckout || trip.stage === "LOST" || trip.stage === "CANCELLED") return null;
  const first = trip.boats[0] ?? null;
  const pay = trip.canPay ? payNowOf(trip.money.options) : null;
  if (pay) {
    const due = trip.money.dueDate ? dueDateLabel(trip.money.dueDate) : null;
    return {
      kind: "pay",
      amountCents: pay.amountCents,
      note:
        trip.stage === "QUOTED"
          ? "To reserve your date"
          : due
            ? `${trip.overdue ? "Was due" : "Due"} ${due}`
            : null,
      option:
        trip.money.options.length === 1 && i.emailVerified && !trip.termsNeeded ? pay.option : null,
    };
  }
  if (trip.stage === "COMPLETED") {
    return first ? { kind: "completed", bookHref: `/boats/${first.boatId}` } : null;
  }
  return {
    kind: "upcoming",
    when: trip.startsAt ? startWords(trip.startsAt, trip.timezone) : null,
    countdown: i.countdown,
    messagesHref: `/profile/messages/${trip.tripId}`,
    directionsHref: first && meetingPlace(first) ? directionsUrl(first) : null,
  };
}
