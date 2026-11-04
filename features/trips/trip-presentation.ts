import { formatInTimeZone } from "date-fns-tz";
import { addDays } from "@/shared/domain/local-time";
import {
  CHANNELS,
  MARKETPLACE_CHANNELS,
  type BusyKind,
  type CancelReason,
  type Channel,
  type LineKind,
  type LostReason,
  type PaymentMethod,
  type PaymentStatus,
  type RefundReason,
  type TripCostKind,
  type TripStage,
} from "@/shared/domain/values";
import type { AttentionFlag } from "./domain/attention";

/**
 * The words the trip screens and messages use for the value lists. Pure and
 * client-safe: no React, no server code. Colors live in the badge components.
 */

export const STAGE_LABELS: Record<TripStage, string> = {
  REQUESTED: "Requested",
  QUOTED: "Quoted",
  RESERVED: "Reserved",
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  LOST: "Lost",
  CANCELLED: "Cancelled",
};

/** Derived from the money, never stored (shared/money paymentStatus). */
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  UNPAID: "Unpaid",
  PARTLY_PAID: "Partly paid",
  DEPOSIT_PAID: "Deposit paid",
  PAID: "Paid",
  OVERPAID: "Overpaid",
  PARTLY_REFUNDED: "Partly refunded",
  REFUNDED: "Refunded",
};

/** Why a trip that received nothing was closed (rule 6.7). */
export const LOST_REASON_LABELS: Record<LostReason, string> = {
  PRICE: "Price",
  WENT_ELSEWHERE: "Went elsewhere",
  DATE_NOT_AVAILABLE: "Date not available",
  NO_ANSWER: "No answer",
  OTHER: "Other",
};

/** Why a trip that received money was cancelled (rule 6.7). */
export const CANCEL_REASON_LABELS: Record<CancelReason, string> = {
  GUEST: "Guest cancelled",
  WEATHER: "Weather",
  BOAT: "Boat problem",
  KOS: "KOS cancelled",
  OTHER: "Other",
};

export const REFUND_REASON_LABELS: Record<RefundReason, string> = {
  CANCELLATION: "Cancellation",
  GOODWILL: "Goodwill",
  PRICE_CHANGE: "Price change",
  DUPLICATE: "Paid twice",
  MISTAKE: "Mistake",
  OTHER: "Other",
};

/** Line kinds as staff read them. The guest's receipt names lines by their own label. */
export const LINE_KIND_LABELS: Record<LineKind, string> = {
  CHARTER: "Charter",
  CLEANING: "Cleaning",
  ADD_ON: "Add-on",
  SERVICE_FEE: "Service fee",
  DISCOUNT: "Discount",
  REFUND_CREDIT: "Refund credit",
  TAX: "Tax",
  OTHER: "Other",
};

export const TRIP_COST_KIND_LABELS: Record<TripCostKind, string> = {
  FUEL: "Fuel",
  DOCKAGE: "Dockage",
  CREW: "Crew",
  OTHER: "Other",
};

/** What needs a person on a trip (attentionFlags), for the board and Needs attention. */
export const ATTENTION_FLAG_LABELS: Record<AttentionFlag, string> = {
  PAID_NOT_RESERVED: "Paid, not reserved",
  REFUND_DUE: "Refund due",
  BALANCE_OVERDUE: "Balance overdue",
  NOT_CONFIRMED_SOON: "Not confirmed, starts soon",
  HOLD_EXPIRING: "Hold expiring",
  OWNER_PAY_MISSING: "Owner pay missing",
  OWNER_PAY_DECISION: "Owner pay to decide",
  REFUND_NEEDS_REVIEW: "Refund to review",
  DISPUTE_OPEN: "Dispute open",
  IMPORT_CLASH: "Calendar clash",
  PAYMENT_ON_CLOSED_TRIP: "Payment on a closed trip",
};

export const CHANNEL_LABELS: Record<Channel, string> = {
  WEBSITE: "Website",
  PHONE: "Phone",
  TEXT: "Text",
  EMAIL: "Email",
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  REFERRAL: "Referral",
  BROKER: "Broker",
  BOATSETTER: "Boatsetter",
  GETMYBOAT: "GetMyBoat",
  WALK_IN: "Walk-in",
  OTHER: "Other",
};

/**
 * The channels a trip can be given. A marketplace trip has no service fee, so
 * only the team (trip:discount) picks one; the trip's own channel always stays.
 */
export function channelChoices(canDiscount: boolean, current: Channel): Channel[] {
  return CHANNELS.filter(
    (c) => canDiscount || c === current || !(MARKETPLACE_CHANNELS as readonly Channel[]).includes(c)
  );
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CARD: "Card",
  BANK_DEBIT: "Bank debit",
  BNPL: "Pay over time",
  ZELLE: "Zelle",
  CASH: "Cash",
  CHECK: "Check",
  WIRE: "Wire",
  MARKETPLACE: "Marketplace payout",
  OTHER: "Other",
};

export const BUSY_KIND_LABELS: Record<BusyKind, string> = {
  QUOTE_HOLD: "Quote hold",
  CHECKOUT_HOLD: "Checkout hold",
  PAYMENT_CLEARING: "Payment clearing",
  TRIP: "Trip",
  OWNER_USE: "Owner use",
  MAINTENANCE: "Maintenance",
  WEATHER: "Weather",
  BLOCK: "Blocked",
};

/**
 * A boat's times in its region's time zone, the same on the server and in the
 * browser:
 * - "Sat, Oct 24 · 10:00 AM – 2:00 PM" within a day
 * - "Sat, Oct 24 · 8:00 PM – midnight" when it ends at the next midnight
 * - "Sat, Oct 24, 10:00 AM – Mon, Oct 26, 6:00 PM" across days
 *
 * `year` adds the year to each date; `zone` adds the zone's short name ("EDT").
 * When the start and end fall either side of a DST change, each time gets its
 * own ("10:00 AM EDT – Mon, Nov 2, 6:00 PM EST"). `tight` drops the spaces
 * around the dash ("10:00 AM–2:00 PM"), as the portals' screens write ranges;
 * the emails and texts keep the spaced form.
 */
export function formatBoatWhen(
  startsAt: Date,
  endsAt: Date,
  timezone: string,
  opts: { year?: boolean; zone?: boolean; tight?: boolean } = {}
): string {
  const at = (d: Date, pattern: string) => formatInTimeZone(d, timezone, pattern);
  const day = (d: Date) => at(d, opts.year ? "EEE, MMM d, yyyy" : "EEE, MMM d");
  const time = (d: Date) => at(d, "h:mm a");
  const endZone = opts.zone ? ` ${at(endsAt, "zzz")}` : "";
  const startZone = opts.zone ? ` ${at(startsAt, "zzz")}` : "";
  // One zone name at the end, unless the clock changed between start and end.
  const from = `${time(startsAt)}${startZone === endZone ? "" : startZone}`;
  const dash = opts.tight ? "–" : " – ";

  const startDay = at(startsAt, "yyyy-MM-dd");
  const endDay = at(endsAt, "yyyy-MM-dd");
  if (startDay === endDay) return `${day(startsAt)} · ${from}${dash}${time(endsAt)}${endZone}`;
  if (endDay === addDays(startDay, 1) && at(endsAt, "HH:mm") === "00:00") {
    return `${day(startsAt)} · ${from}${dash}midnight${endZone}`;
  }
  return `${day(startsAt)}, ${from}${dash}${day(endsAt)}, ${time(endsAt)}${endZone}`;
}
