import { formatInTimeZone } from "date-fns-tz";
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

/**
 * How the portal groups a trip's stage. A Requested or Quoted trip shows
 * only once the owner was asked or answered (a request, PORTALS 4.1); null
 * for the stages owners don't see (an unasked quote, lost).
 */
export function ownerCharterStatus(
  stage: TripStage,
  answer?: { askedAt: Date | null; confirmedAt: Date | null; declinedAt: Date | null }
): OwnerCharterStatus | null {
  if (stage === "REQUESTED" || stage === "QUOTED") {
    return answer && (answer.askedAt || answer.confirmedAt || answer.declinedAt) ? "REQUEST" : null;
  }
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
  if (i.hold === "DISPUTE_OPEN") return "DISPUTE";
  if (i.hold === "REFUNDED_BEFORE_TRIP") return "ON_HOLD";
  const p = i.position;
  if (!p || p.owedCents <= 0) return "NONE";
  if (p.paidCents >= p.owedCents) {
    const toYou = i.paidToYouCents ?? p.paidCents;
    return toYou < p.owedCents ? "PAID_TO_PREVIOUS" : "PAID";
  }
  if (i.endsAt.getTime() > now.getTime()) return "BOOKED";
  if (p.heldCents > 0) return "HELD";
  if (p.pendingCents > 0) return "SENDING";
  return "TO_BE_PAID";
}

/** When a boat has no photo yet. */
export const BOAT_FALLBACK_IMAGE = "/images/herooption22.jpg";

export type ChipTone = "success" | "info" | "warning" | "muted" | "destructive";

/** Owner-facing words for a charter's state. */
export function charterStatus(
  c: Pick<OwnerCharter, "status" | "confirmed" | "endsAt"> & {
    answer?: Pick<OwnerCharter["answer"], "state">;
  },
  now: Date = new Date()
): { label: string; tone: ChipTone } {
  if (c.status === "CANCELLED") return { label: "Cancelled", tone: "destructive" };
  if (c.status === "REQUEST") {
    switch (c.answer?.state) {
      case "YES":
        return { label: "You said yes", tone: "info" };
      case "NO":
        return { label: "You said no", tone: "muted" };
      case "LATE":
        return { label: "Answer late", tone: "warning" };
      default:
        return { label: "Waiting on you", tone: "warning" };
    }
  }
  if (c.status === "COMPLETED" || c.endsAt < now) return { label: "Completed", tone: "muted" };
  return c.confirmed ? { label: "Confirmed", tone: "success" } : { label: "Booked", tone: "info" };
}

/** The charter's pay as a whole-dollar amount; null while the team decides it, or for a manager. */
export function payoutAmount(c: Pick<OwnerCharter, "payoutCents" | "payState">): string | null {
  const state = c.payState ?? "NONE";
  if (c.payoutCents === null || state === "NONE" || state === "DECIDING") return null;
  return formatCentsAsWholeDollars(c.payoutCents);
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

/** "2:00 PM–6:00 PM" on the boat's clock (a multi-day trip shows both dates: "Jul 4–Jul 6"). */
export function tripTimeRange(t: { startsAt: Date; endsAt: Date; timezone: string }): string {
  const sameDay =
    formatInTimeZone(t.startsAt, t.timezone, "yyyy-MM-dd") ===
    formatInTimeZone(new Date(t.endsAt.getTime() - 1), t.timezone, "yyyy-MM-dd");
  const start = formatInTimeZone(t.startsAt, t.timezone, "h:mm a");
  return sameDay
    ? `${start}–${formatInTimeZone(t.endsAt, t.timezone, "h:mm a")}`
    : `${formatInTimeZone(t.startsAt, t.timezone, "MMM d")}–${formatInTimeZone(t.endsAt, t.timezone, "MMM d")}`;
}

/**
 * A day as the portal writes it, on the boat's clock: "Wed, Oct 28", with
 * the year only when it isn't this year ("Sat, Jan 9, 2027").
 */
export function ownerDay(at: Date, timezone: string, now: Date = new Date()): string {
  const sameYear =
    formatInTimeZone(at, timezone, "yyyy") === formatInTimeZone(now, timezone, "yyyy");
  return formatInTimeZone(at, timezone, sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy");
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

/** What an owner blocks dates for, in the block sheet (PORTALS 4.2). */
export const OWNER_BLOCK_OPTIONS = [
  { kind: "OWNER_USE", label: "Using it" },
  { kind: "MAINTENANCE", label: "Maintenance" },
  { kind: "BLOCK", label: "Blocked" },
] as const satisfies readonly { kind: BlockKind; label: string }[];

export const OWNER_BLOCK_KINDS = OWNER_BLOCK_OPTIONS.map((o) => o.kind) as [
  (typeof OWNER_BLOCK_OPTIONS)[number]["kind"],
  ...(typeof OWNER_BLOCK_OPTIONS)[number]["kind"][],
];

/** The owner's boat page tabs (PORTALS 4.2, `?tab=`). Rates and rules is for the Owner role. */
export const OWNER_BOAT_TABS = [
  { key: "calendar", label: "Calendar", ownersOnly: false },
  { key: "rates", label: "Rates and rules", ownersOnly: true },
  { key: "listing", label: "Listing", ownersOnly: false },
] as const;

export type OwnerBoatTab = (typeof OWNER_BOAT_TABS)[number]["key"];

/** The tabs this viewer gets: managers see no Rates and rules (no money, 4.3). */
export function ownerBoatTabs(role: "OWNER" | "MANAGER") {
  return OWNER_BOAT_TABS.filter((t) => !t.ownersOnly || role === "OWNER");
}

/** The tab a `?tab=` asks for, if this viewer may see it; the calendar otherwise. */
export function ownerBoatTab(raw: unknown, role: "OWNER" | "MANAGER"): OwnerBoatTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return ownerBoatTabs(role).find((t) => t.key === value)?.key ?? "calendar";
}
