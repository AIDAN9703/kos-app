import { checkBoatWindow, type BoatRuleFacts } from "@/features/trips/domain/boat-rules";
import type { OwnerApproval } from "@/shared/domain/values";
import type { LocalDate } from "@/shared/domain/local-time";
import type { BusyKind } from "@/shared/domain/values";
import { serviceFeeCents } from "@/shared/money/lines";
import { charterFromRates, suggestedOwnerPayCents } from "@/shared/money/rates";
import type { Bps, Cents } from "@/shared/money/types";
import { draftEconomics } from "./draft-money";
import {
  LAST_START_MINUTE,
  START_STEP_MINUTES,
  shortClockLabel,
  slotWindow,
  spanLabel,
  type SlotLength,
} from "./slot";

/**
 * Find a free boat (PORTALS 9.4, 9.5): for a slot and a group, the boats free
 * then, with the all-in price for that length and what KOS keeps, and the
 * ones that aren't, each with why. One rule for the Calendar, the composer's
 * Free boats and the lead face. Pure: the door reads the boats, their busy
 * rows and imported events, and the captain estimate.
 *
 * A boat is free when it's live, seats the group, and for the slot on its
 * own clock: the time hasn't passed, its insurance is good, it's inside its
 * operating hours, notice and minimum length, and nothing on its calendar or
 * an imported calendar overlaps the trip with its turnaround after it.
 */

/** A boat as Find reads it: the booking rules' facts, and what a card shows. */
export interface FleetBoatFacts extends BoatRuleFacts {
  /** boat.owner_approval (0091): ask before each booking, or pre-approved. */
  ownerApproval: OwnerApproval;
  image: string | null;
  /** "Azimut 55", or null when the boat has no make. */
  model: string | null;
  ownerName: string;
}

/** A live busy_time row: a trip, a hold or a block. */
export interface BusyStretch {
  boatId: string;
  kind: BusyKind;
  startsAt: Date;
  endsAt: Date;
  busyUntil: Date;
  note: string | null;
}

/** An event from one of the boat's imported calendars. */
export interface ImportedStretch {
  boatId: string;
  startsAt: Date;
  endsAt: Date;
  summary: string | null;
}

/**
 * Does the owner have to say yes first (PORTALS 7.1)? KOS fleet boats never
 * ask; every other boat as its owner_approval says (an Instant Book boat is
 * always pre-approved, a check in the database).
 */
export type ApprovalKind = "fleet" | "pre-approved" | "asks";

export const OWNER_APPROVAL_LABELS: Record<ApprovalKind, string> = {
  fleet: "KOS fleet",
  "pre-approved": "Pre-approved",
  asks: "Asks owner",
};

export function ownerApproval(boat: Pick<FleetBoatFacts, "ownerIsHouse" | "ownerApproval">): ApprovalKind {
  if (boat.ownerIsHouse) return "fleet";
  return boat.ownerApproval === "PRE_APPROVED" ? "pre-approved" : "asks";
}

/** What the slot costs the guest on this boat, and what KOS keeps of it. */
export interface SlotQuote {
  charterCents: Cents;
  cleaningCents: Cents;
  feeCents: Cents;
  /** Charter, cleaning and the service fee on both: what the guest pays (rule 4.1). */
  allInCents: Cents;
  /** The rate's owner net for the length; 0 on a KOS fleet boat; null when the rate has no net. */
  ownerPayCents: Cents | null;
  captainCents: Cents | null;
  /** All-in less owner pay and the captain estimate; null when owner pay isn't known. */
  kosKeepsCents: Cents | null;
  keepsPercent: string | null;
  lowMargin: boolean;
}

export interface SlotBoat {
  boat: FleetBoatFacts;
  startsAt: Date;
  endsAt: Date;
  approval: ApprovalKind;
  /** Null when no rate fits the length: staff price it by hand. */
  quote: SlotQuote | null;
}

export interface BusySlotBoat {
  boat: FleetBoatFacts;
  startsAt: Date;
  endsAt: Date;
  approval: ApprovalKind;
  /** Why it isn't free, in a few words: "Busy 9 AM–3 PM", "Runs 9 AM–6 PM". */
  reason: string;
}

export interface FindInput {
  boats: readonly FleetBoatFacts[];
  busy: readonly BusyStretch[];
  imports: readonly ImportedStretch[];
  date: LocalDate;
  startMinute: number;
  length: SlotLength;
  guests: number;
  now: Date;
  serviceFeeBps: Bps;
  /** What a captain costs KOS, as an estimate until one is assigned; null for none. */
  captainEstimateCents: Cents | null;
  /**
   * Staff who see every trip (admins): a block's note (or its kind) and an
   * imported event's summary in the reason. Others get "Busy", as on their
   * Calendar (calendar-scope): an imported summary often carries another
   * platform's guest.
   */
  detailed?: boolean;
}

/** The words for a block on the calendar or in a reason (PORTALS 9.5: "Owner using it"). */
export const BLOCK_WORDS: Partial<Record<BusyKind, string>> = {
  OWNER_USE: "Owner using it",
  MAINTENANCE: "Maintenance",
  WEATHER: "Weather",
  BLOCK: "Blocked",
};

const TRIP_KINDS: readonly BusyKind[] = ["QUOTE_HOLD", "CHECKOUT_HOLD", "PAYMENT_CLEARING", "TRIP"];

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The trip overlaps [from, until) once the boat's turnaround is added after it. */
function overlaps(startsAt: Date, busyUntil: Date, from: Date, until: Date): boolean {
  return startsAt.getTime() < until.getTime() && busyUntil.getTime() > from.getTime();
}

/**
 * Why the boat can't take the slot, or null when it can. The first reason
 * wins, the most final first: the past, insurance, its calendar, an imported
 * calendar, then its hours, notice and minimum.
 */
export function unavailableReason(
  boat: FleetBoatFacts,
  window: { startsAt: Date; endsAt: Date },
  i: Pick<FindInput, "busy" | "imports" | "guests" | "now" | "date" | "detailed">
): string | null {
  const violations = checkBoatWindow({
    boat,
    tripRegionId: null,
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    guestCount: i.guests,
    now: i.now,
    mode: "staff",
    instantBook: false,
  });
  const has = (code: string) => violations.some((v) => v.code === code);
  if (has("IN_PAST")) return "Already started";
  if (has("INSURANCE_EXPIRED")) return "Insurance expired";

  const busyUntil = new Date(window.endsAt.getTime() + boat.turnaroundMinutes * 60_000);
  const clash = i.busy.find(
    (b) => b.boatId === boat.boatId && overlaps(window.startsAt, busyUntil, b.startsAt, b.busyUntil)
  );
  if (clash) {
    const span = spanLabel(clash.startsAt, clash.endsAt, boat.timezone, i.date);
    if (TRIP_KINDS.includes(clash.kind) || !i.detailed) return `Busy ${span}`;
    return `${clash.note?.trim() || BLOCK_WORDS[clash.kind] || "Blocked"} ${span}`;
  }
  const imported = i.imports.find((e) => {
    if (e.boatId !== boat.boatId) return false;
    const paddedEnd = new Date(e.endsAt.getTime() + boat.turnaroundMinutes * 60_000);
    return overlaps(window.startsAt, busyUntil, e.startsAt, paddedEnd);
  });
  if (imported) {
    const span = spanLabel(imported.startsAt, imported.endsAt, boat.timezone, i.date);
    return i.detailed ? `${imported.summary?.trim() || "Imported calendar"} ${span}` : `Busy ${span}`;
  }

  if (has("OUTSIDE_HOURS") && boat.operatingStartMinute !== null && boat.operatingEndMinute !== null) {
    return `Runs ${shortClockLabel(boat.operatingStartMinute)}–${shortClockLabel(boat.operatingEndMinute)}`;
  }
  if (has("INSIDE_NOTICE") && boat.advanceNoticeHours !== null) {
    return `Needs ${plural(boat.advanceNoticeHours, "hour")}' notice`;
  }
  if (has("BELOW_MIN_HOURS") && boat.minRentalHours !== null) {
    return `${plural(boat.minRentalHours, "hour")} minimum`;
  }
  return null;
}

/** The all-in price for the slot from the boat's rates, and what KOS keeps; null with no rate for the length. */
export function slotQuote(
  boat: FleetBoatFacts,
  window: { startsAt: Date; endsAt: Date },
  o: { serviceFeeBps: Bps; captainEstimateCents: Cents | null }
): SlotQuote | null {
  const charter = charterFromRates(boat.rates, window.startsAt, window.endsAt);
  if (!charter) return null;
  const charterCents = charter.unitCents * charter.quantity;
  const cleaningCents = boat.cleaningFeeCents ?? 0;
  const feeCents = serviceFeeCents(charterCents + cleaningCents, o.serviceFeeBps);
  const ownerPayCents = boat.ownerIsHouse
    ? 0
    : suggestedOwnerPayCents({ isHouse: false, charter });
  const econ = draftEconomics({
    lines: [
      { kind: "CHARTER", amountCents: charterCents, kosCostCents: null },
      { kind: "CLEANING", amountCents: cleaningCents, kosCostCents: null },
      { kind: "SERVICE_FEE", amountCents: feeCents, kosCostCents: null },
    ],
    boats: [
      {
        ownerIsHouse: boat.ownerIsHouse,
        ownerPayCents,
        captainCostCents: o.captainEstimateCents,
      },
    ],
    serviceFeeBps: o.serviceFeeBps,
  });
  const known = ownerPayCents !== null;
  return {
    charterCents,
    cleaningCents,
    feeCents,
    allInCents: econ.grossCents,
    ownerPayCents,
    captainCents: o.captainEstimateCents,
    kosKeepsCents: known ? econ.kosKeepsCents : null,
    keepsPercent: known ? econ.keepsPercent : null,
    lowMargin: known && econ.lowMargin,
  };
}

/** Free first: priced before unpriced, then the fewest spare seats, the lowest price, the name. */
function byFit(a: SlotBoat, b: SlotBoat): number {
  if ((a.quote === null) !== (b.quote === null)) return a.quote === null ? 1 : -1;
  const spare = a.boat.capacity - b.boat.capacity;
  if (spare !== 0) return spare;
  const price = (a.quote?.allInCents ?? 0) - (b.quote?.allInCents ?? 0);
  if (price !== 0) return price;
  return a.boat.name.localeCompare(b.boat.name);
}

/**
 * Every live boat that seats the group, split into free (best fit first)
 * and not free (by name, each with its reason). Boats that are off, have no
 * region or are too small are left out: they're never the answer.
 */
export function findFreeBoats(
  i: FindInput,
  o: { quotes?: boolean } = {}
): { free: SlotBoat[]; busy: BusySlotBoat[] } {
  const free: SlotBoat[] = [];
  const busy: BusySlotBoat[] = [];
  for (const boat of i.boats) {
    if (!boat.active || boat.regionId === null || boat.capacity < i.guests) continue;
    const window = slotWindow(i.date, i.startMinute, i.length, boat.timezone);
    const approval = ownerApproval(boat);
    const reason = unavailableReason(boat, window, i);
    if (reason !== null) {
      busy.push({ boat, ...window, approval, reason });
      continue;
    }
    const quote =
      o.quotes === false
        ? null
        : slotQuote(boat, window, {
            serviceFeeBps: i.serviceFeeBps,
            captainEstimateCents: i.captainEstimateCents,
          });
    free.push({ boat, ...window, approval, quote });
  }
  free.sort(byFit);
  busy.sort((a, b) => a.boat.name.localeCompare(b.boat.name));
  return { free, busy };
}

/**
 * The next start the same day when some boat is free, half an hour at a
 * time up to 10 PM: "3 boats are free at 2 PM". Null when none is.
 */
export function nextFreeStart(i: FindInput): { startMinute: number; freeCount: number } | null {
  for (
    let minute = i.startMinute + START_STEP_MINUTES;
    minute <= LAST_START_MINUTE;
    minute += START_STEP_MINUTES
  ) {
    const { free } = findFreeBoats({ ...i, startMinute: minute }, { quotes: false });
    if (free.length > 0) return { startMinute: minute, freeCount: free.length };
  }
  return null;
}
