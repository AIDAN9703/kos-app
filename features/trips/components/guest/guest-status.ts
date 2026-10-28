import { format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { formatCents } from "@/shared/money/cents";

/**
 * The guest trip page's status line: where the trip stands and the one
 * next step, in plain words (no stepper). Pure.
 */

const DEPOSIT_WORDS = "the deposit";

function due(d: string | null): string {
  return d ? ` by ${format(parseISO(d), "MMM d")}` : " before the trip";
}

export function guestNextStep(trip: MyTripVM): string {
  const { money } = trip;
  if (trip.inCheckout) {
    if (!trip.canPay) {
      return "This booking isn't paid yet. If you left checkout, nothing was charged and the time is released within the hour.";
    }
    const until = trip.holdExpiresAt
      ? ` until ${formatInTimeZone(trip.holdExpiresAt, trip.timezone, "h:mm a")}`
      : "";
    return `This booking isn't paid yet. Your time is held${until} while you finish paying.`;
  }
  switch (trip.stage) {
    case "REQUESTED":
      return "Next: we check the date with the owner and email you the link to pay, usually within 24 hours.";
    case "QUOTED": {
      // PORTALS 7.9: on an Ask boat Pay waits for the owner's yes.
      if (trip.payLock) return `${trip.payLock} We'll email you as soon as you can pay.`;
      if (money.clearingCents > 0) {
        return "Your bank payment is clearing. Your date is held while it does, which can take a few days.";
      }
      const deposit = money.options.find((o) => o.option === "DEPOSIT");
      const full = money.options.find((o) => o.option === "FULL");
      const held = trip.holdExpiresAt
        ? ` Your date is held until ${formatInTimeZone(trip.holdExpiresAt, trip.timezone, "MMM d, h:mm a")}.`
        : "";
      if (deposit) {
        return `Next: pay ${DEPOSIT_WORDS} of ${formatCents(deposit.amountCents)} to reserve your date.${held}`;
      }
      if (full) return `Next: pay ${formatCents(full.amountCents)} to reserve your date.${held}`;
      return "We're updating your price. We'll email you when it's ready.";
    }
    case "RESERVED":
      return money.balanceCents > 0
        ? `Reserved. Next: the balance of ${formatCents(money.balanceCents)} is due${due(money.dueDate)}.`
        : "Paid in full. We'll confirm your boat and captain before the trip.";
    case "CONFIRMED":
      return money.balanceCents > 0
        ? `Confirmed. The balance of ${formatCents(money.balanceCents)} is due${due(money.dueDate)}.`
        : "Confirmed. Your trip details arrive 48 hours before you sail.";
    case "COMPLETED":
      return money.balanceCents > 0
        ? `Thanks for sailing with KOS Yachts. A balance of ${formatCents(money.balanceCents)} is still open.`
        : "Thanks for sailing with KOS Yachts.";
    case "LOST":
      return "This request is closed. Contact us and we'll find you another date or boat.";
    case "CANCELLED":
      return trip.closed
        ? `This trip was cancelled on ${formatInTimeZone(trip.closed.at, trip.timezone, "MMM d, yyyy")}.`
        : "This trip was cancelled.";
  }
}
