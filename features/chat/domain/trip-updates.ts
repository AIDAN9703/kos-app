import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { TripStage } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";

/**
 * A trip's key updates as the lines its guest reads in the trip's messages
 * (ARCHITECTURE 7.1): the one mapping from the event log to the thread.
 * logEvent hands it each trip event, in the event's own transaction, and
 * what it returns is posted as is: the words are stored, so the thread reads
 * the same later. Nothing internal ever posts: notes, owner pay, costs,
 * commission, holds, owners' answers and the team's other steps. Nor does a
 * write where the team unticked "Tell the guest" (data.notifyGuest false: a
 * cancel, a booked trip's new price): the guest hears of it neither by
 * email nor here.
 */

/** The event types that can post a line. Any other posts nothing and costs no read. */
export const TRIP_UPDATE_TYPES: ReadonlySet<string> = new Set([
  EVENT_TYPES.QUOTE_SENT,
  EVENT_TYPES.PRICED,
  EVENT_TYPES.PAYMENT_RECEIVED,
  EVENT_TYPES.PAYMENT_RECORDED,
  EVENT_TYPES.PAYMENT_CORRECTED,
  EVENT_TYPES.STAGE_CHANGED,
  EVENT_TYPES.RESCHEDULED,
  EVENT_TYPES.BOAT_SWAPPED,
  EVENT_TYPES.CAPTAIN_ASSIGNED,
]);

/** The event, as logEvent has it. */
interface TripUpdateEvent {
  type: string;
  before?: unknown;
  after?: unknown;
  data?: Record<string, unknown>;
}

/** What a line needs from the trip, read in the event's transaction after the change. */
export interface TripUpdateFacts {
  stage: TripStage;
  /** An Instant Book trip still in checkout: nothing posts until it's paid. */
  hidden: boolean;
  /** A trip staff saved and haven't sent: its boat, time and captain are still being worked out. */
  draft: boolean;
  timezone: string;
  /** The boats still on the trip. */
  boatCount: number;
  /** The boat on the event's trip boat now: the one moved, or the one swapped in. */
  boatName: string | null;
  /** The captain on the event's trip boat now. */
  captainFirstName: string | null;
}

/** The stages where the guest has a price to change: quoted, and not closed. */
const PRICED_STAGES: readonly TripStage[] = ["QUOTED", "RESERVED", "CONFIRMED"];

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

function cents(value: unknown, key: string): number | null {
  const n = field(value, key);
  return typeof n === "number" && Number.isInteger(n) ? n : null;
}

function time(value: unknown, key: string): Date | null {
  const t = field(value, key);
  const at = t instanceof Date ? t : typeof t === "string" ? new Date(t) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

/** What changes on a draft without a line: the guest hears of the trip with its quote. */
const QUIET_ON_A_DRAFT: ReadonlySet<string> = new Set([
  EVENT_TYPES.RESCHEDULED,
  EVENT_TYPES.BOAT_SWAPPED,
  EVENT_TYPES.CAPTAIN_ASSIGNED,
]);

/** The line this event posts to the guest, or null for none. */
export function tripUpdateLine(event: TripUpdateEvent, facts: TripUpdateFacts): string | null {
  if (facts.hidden || event.data?.notifyGuest === false) return null;
  if (facts.draft && QUIET_ON_A_DRAFT.has(event.type)) return null;
  switch (event.type) {
    case EVENT_TYPES.QUOTE_SENT: {
      const total = cents(event.data, "totalCents");
      return total === null ? null : `Quote sent: ${formatCents(total)}`;
    }
    case EVENT_TYPES.PRICED: {
      // Before a quote, the price is still being worked out.
      if (!PRICED_STAGES.includes(facts.stage)) return null;
      const total = cents(event.after, "totalCents");
      return total === null || total === cents(event.before, "totalCents")
        ? null
        : `New price: ${formatCents(total)}`;
    }
    case EVENT_TYPES.PAYMENT_RECEIVED:
    case EVENT_TYPES.PAYMENT_RECORDED: {
      const amount = cents(event.after, "amountCents");
      return amount === null ? null : `Payment received: ${formatCents(amount)}`;
    }
    case EVENT_TYPES.PAYMENT_CORRECTED: {
      // A payment recorded by mistake, taken back: what's paid went down by it.
      const before = cents(event.before, "paidCents");
      const after = cents(event.after, "paidCents");
      return before === null || after === null || before <= after
        ? null
        : `Payment removed: ${formatCents(before - after)} (recorded by mistake)`;
    }
    case EVENT_TYPES.STAGE_CHANGED: {
      const to = field(event.after, "stage");
      if (to === "CONFIRMED") return "Booking confirmed";
      if (to === "CANCELLED") return "Trip cancelled";
      return null;
    }
    case EVENT_TYPES.RESCHEDULED: {
      const startsAt = time(event.after, "startsAt");
      const endsAt = time(event.after, "endsAt");
      if (!startsAt || !endsAt) return null;
      const when = formatBoatWhen(startsAt, endsAt, facts.timezone, {
        zone: true,
        tight: true,
      });
      return facts.boatCount > 1 && facts.boatName
        ? `New time for ${facts.boatName}: ${when}`
        : `New time: ${when}`;
    }
    case EVENT_TYPES.BOAT_SWAPPED:
      return facts.boatName ? `New boat: ${facts.boatName}` : null;
    case EVENT_TYPES.CAPTAIN_ASSIGNED: {
      // A captain put on the boat: not one taken off, nor the same one's cost changed.
      const captain = field(event.after, "captainUserId");
      if (typeof captain !== "string" || captain === field(event.before, "captainUserId")) {
        return null;
      }
      return facts.captainFirstName ? `Your captain: ${facts.captainFirstName}` : null;
    }
    default:
      return null;
  }
}
