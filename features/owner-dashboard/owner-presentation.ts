import { formatInTimeZone } from "date-fns-tz";
import { autoPayoutDate } from "@/features/owner-accounts/owner-accounts.constants";
import type { BlockKind, RateUnit, TripStage } from "@/shared/domain/values";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import type { PayoutHold, PayoutPosition } from "@/shared/money";
import type { OwnerBoat, OwnerCharter, OwnerCharterStatus, OwnerPayState } from "./owner.types";

/** Owner-facing words and small formats for the portal. Pure, client-safe. */

const STATUS_BY_STAGE: Partial<Record<TripStage, OwnerCharterStatus>> = {
  RESERVED: "BOOKED",
  CONFIRMED: "BOOKED",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
};

/** How the portal groups a trip's stage; null for stages owners don't see (requests, quotes, lost). */
export function ownerCharterStatus(stage: TripStage): OwnerCharterStatus | null {
  return STATUS_BY_STAGE[stage] ?? null;
}

/**
 * Where the owner's pay for one trip boat stands, from what holds it
 * (payoutHold) and what went out (payoutPosition). The position's paid counts
 * every owner's payouts; `paidToYouCents` (this owner's own) tells a trip
 * paid to the boat's previous owner from one paid to them.
 */
export function ownerPayState(
  i: {
    hold: PayoutHold | null;
    position: PayoutPosition | null;
    endsAt: Date;
    paidToYouCents?: number;
  },
  now: Date
): OwnerPayState {
  if (i.hold === "CANCELLED_AWAITING_DECISION" || i.hold === "DROPPED_AWAITING_DECISION") {
    return "DECIDING";
  }
  if (i.hold === "DISPUTE_OPEN" || i.hold === "REFUNDED_BEFORE_TRIP") return "ON_HOLD";
  const p = i.position;
  if (!p || p.owedCents <= 0) return "NONE";
  if (p.paidCents >= p.owedCents) {
    const toYou = i.paidToYouCents ?? p.paidCents;
    return toYou < p.owedCents ? "PAID_TO_PREVIOUS" : "PAID";
  }
  if (i.endsAt.getTime() > now.getTime()) return "BOOKED";
  if (p.heldCents + p.pendingCents > 0) return "HELD";
  return "TO_BE_PAID";
}

/** When a boat has no photo yet. */
export const BOAT_FALLBACK_IMAGE = "/images/herooption22.jpg";

export type ChipTone = "success" | "info" | "warning" | "muted" | "destructive";

/** Owner-facing words for a charter's state. */
export function charterStatus(
  c: Pick<OwnerCharter, "status" | "confirmed" | "endsAt">,
  now: Date = new Date()
): { label: string; tone: ChipTone } {
  if (c.status === "CANCELLED") return { label: "Cancelled", tone: "destructive" };
  if (c.status === "COMPLETED" || c.endsAt < now) return { label: "Completed", tone: "muted" };
  return c.confirmed ? { label: "Confirmed", tone: "success" } : { label: "Booked", tone: "info" };
}

const PAY_NOTES: Record<OwnerPayState, string> = {
  BOOKED: "Booked",
  TO_BE_PAID: "To be paid",
  HELD: "On its way",
  PAID: "Paid",
  PAID_TO_PREVIOUS: "Paid to the previous owner",
  DECIDING: "Being confirmed",
  ON_HOLD: "On hold",
  NONE: "—",
};

/** What the undated pay states mean. BOOKED and HELD carry the payout date (payStateHelp). */
const PAY_STATE_HELP: Record<Exclude<OwnerPayState, "BOOKED" | "HELD">, string> = {
  TO_BE_PAID: "The trip is over. KOS pays you within a day or two.",
  PAID: "In your bank.",
  PAID_TO_PREVIOUS:
    "KOS paid this trip to the boat's previous owner. Ask the KOS team if that's not right.",
  DECIDING:
    "The trip was cancelled, or your boat was taken off it. The KOS team is confirming your share.",
  ON_HOLD: "A payment problem on this trip is being sorted out. KOS will be in touch.",
  NONE: "Nothing is owed for this trip.",
};

/**
 * What a charter's pay state means, for a tooltip or a line under the table.
 * Booked and held pay print the date the run pays it (autoPayoutDate, in the
 * trip's zone), never "the day after".
 */
export function payStateHelp(
  state: OwnerPayState,
  c: Pick<OwnerCharter, "endsAt" | "timezone">,
  now: Date = new Date()
): string {
  if (state !== "BOOKED" && state !== "HELD") return PAY_STATE_HELP[state];
  const on = formatInTimeZone(autoPayoutDate(c.endsAt, c.timezone, now), c.timezone, "EEE, MMM d");
  return state === "BOOKED"
    ? `The trip is ahead. KOS pays you ${on}.`
    : `Set aside in your Stripe account. It goes to your bank ${on}.`;
}

export const PAY_STATE_TONES: Record<OwnerPayState, ChipTone> = {
  BOOKED: "info",
  TO_BE_PAID: "warning",
  HELD: "info",
  PAID: "success",
  PAID_TO_PREVIOUS: "muted",
  DECIDING: "muted",
  ON_HOLD: "warning",
  NONE: "muted",
};

/** "$1,250" and "Paid" / "To be paid" / "Booked"; no amount while the team decides it. */
export function payoutSummary(c: Pick<OwnerCharter, "payoutCents" | "paidOutCents" | "payState">): {
  amount: string | null;
  note: string;
} {
  const state = c.payState ?? "NONE";
  if (c.payoutCents === null || state === "NONE" || state === "DECIDING") {
    return { amount: null, note: PAY_NOTES[state] };
  }
  const partly = state === "TO_BE_PAID" && c.paidOutCents > 0;
  return {
    amount: formatCentsAsWholeDollars(c.payoutCents),
    note: partly ? `${formatCentsAsWholeDollars(c.paidOutCents)} paid` : PAY_NOTES[state],
  };
}

/** "yacht" → "Yacht", "JET_SKI" → "Jet ski". */
export function categoryLabel(category: string): string {
  const words = category.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type ListingState = Pick<OwnerBoat, "id" | "active" | "managedBy" | "listingStatus">;

/** True while a self-listed boat is still being built or waits for KOS to turn it on. */
export function isListingInProgress(boat: ListingState): boolean {
  return boat.managedBy === "OWNER" && boat.listingStatus !== "APPROVED";
}

/** The chip on a boat card: where its listing stands. */
export function listingChip(boat: ListingState): { label: string; tone: ChipTone } {
  switch (boat.managedBy === "OWNER" ? boat.listingStatus : "APPROVED") {
    case "DRAFT":
      return { label: "Draft", tone: "muted" };
    case "IN_REVIEW":
      return { label: "With KOS", tone: "info" };
    case "CHANGES_REQUESTED":
      return { label: "Changes requested", tone: "warning" };
    default:
      if (boat.active) return { label: "Live", tone: "success" };
      return { label: boat.managedBy === "OWNER" ? "Hidden" : "Not listed", tone: "muted" };
  }
}

/** Listings in progress open the listing flow; everything else its portal page. */
export function ownerBoatHref(boat: ListingState): string {
  return isListingInProgress(boat) ? `/list-your-boat/${boat.id}` : `/owner/boats/${boat.id}`;
}

/** "2:00 PM – 6:00 PM" on the boat's clock (a multi-day trip shows both dates). */
export function tripTimeRange(t: { startsAt: Date; endsAt: Date; timezone: string }): string {
  const sameDay =
    formatInTimeZone(t.startsAt, t.timezone, "yyyy-MM-dd") ===
    formatInTimeZone(new Date(t.endsAt.getTime() - 1), t.timezone, "yyyy-MM-dd");
  const start = formatInTimeZone(t.startsAt, t.timezone, "h:mm a");
  return sameDay
    ? `${start} – ${formatInTimeZone(t.endsAt, t.timezone, "h:mm a")}`
    : `${formatInTimeZone(t.startsAt, t.timezone, "MMM d")} – ${formatInTimeZone(t.endsAt, t.timezone, "MMM d")}`;
}

/** "4 hours" or "3 days". */
export function tripLength(t: { startsAt: Date; endsAt: Date }): string {
  const h = Math.round((t.endsAt.getTime() - t.startsAt.getTime()) / 36e5);
  if (h >= 24) {
    const days = Math.round(h / 24);
    return `${days} ${days === 1 ? "day" : "days"}`;
  }
  return `${h} ${h === 1 ? "hour" : "hours"}`;
}

export function guestsLabel(guests: number): string {
  return `${guests} ${guests === 1 ? "guest" : "guests"}`;
}

/** "4 hours", "1 day", "2 weeks". */
export function rateLength(r: { unit: RateUnit; quantity: number }): string {
  const word = r.unit === "HOUR" ? "hour" : r.unit === "DAY" ? "day" : "week";
  return `${r.quantity} ${word}${r.quantity === 1 ? "" : "s"}`;
}

export const BLOCK_KIND_LABELS: Record<BlockKind, string> = {
  OWNER_USE: "Owner use",
  MAINTENANCE: "Maintenance",
  WEATHER: "Weather",
  BLOCK: "Blocked",
};

/** The reasons an owner picks from when blocking dates. */
export const OWNER_BLOCK_KINDS = [
  "OWNER_USE",
  "MAINTENANCE",
] as const satisfies readonly BlockKind[];
