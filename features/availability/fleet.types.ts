import type { LocalDate } from "@/shared/domain/local-time";
import type { RegionId } from "@/shared/domain/values";
import type { GridItem, GridRange } from "./domain/fleet-calendar";
import type { ApprovalKind, SlotQuote } from "./domain/free-boats";
import type { SlotLength } from "./domain/slot";

/**
 * View models for the Calendar's grid and Find a free boat (client-safe).
 * The doors are fleet-calendar.data.ts and free-boats.data.ts.
 */

/** The Calendar's size filter: how many guests a boat takes. */
export const BOAT_SIZES = ["small", "mid", "large"] as const;

export type BoatSize = (typeof BOAT_SIZES)[number];

export const BOAT_SIZE_LABELS: Record<BoatSize, string> = {
  small: "Up to 6 guests",
  mid: "7 to 12 guests",
  large: "13 or more",
};

/** What Find asks: a slot on each boat's clock, a group, and the filters. */
export interface SlotQuery {
  date: LocalDate;
  startMinute: number;
  length: SlotLength;
  guests: number;
  regionId: RegionId | null;
  ownerAccountId?: string | null;
  size?: BoatSize | null;
}

/** A boat as a Find card or a busy row. */
export interface FindBoat {
  boatId: string;
  name: string;
  image: string | null;
  model: string | null;
  capacity: number;
  ownerName: string;
  ownerIsHouse: boolean;
  timezone: string;
  approval: ApprovalKind;
  /** The slot on this boat's clock. */
  startsAt: Date;
  endsAt: Date;
}

export interface FreeBoatCard extends FindBoat {
  /**
   * The price for the slot, or null when no rate fits the length. For a
   * viewer without economics, the owner pay, captain and KOS keeps fields are
   * null and lowMargin is false.
   */
  quote: SlotQuote | null;
}

export interface BusyBoatCard extends FindBoat {
  /** "Busy 9 AM–3 PM", "Runs 9 AM–6 PM", "Insurance expired". */
  reason: string;
}

export interface FreeBoatsResult {
  query: SlotQuery;
  free: FreeBoatCard[];
  busy: BusyBoatCard[];
  /** With nothing free: the next start that day with a free boat. */
  next: { startMinute: number; freeCount: number } | null;
  /** The captain estimate used in KOS keeps (admins), or null. */
  captainEstimateCents: number | null;
  canSeeEconomics: boolean;
}

/** One boat's row on the grid. */
export interface FleetCalendarRow {
  boatId: string;
  name: string;
  image: string | null;
  model: string | null;
  capacity: number;
  timezone: string;
  items: GridItem[];
}

export interface FleetCalendarVM {
  from: LocalDate;
  range: GridRange;
  days: LocalDate[];
  /** Today on the company's clock (Miami). */
  today: LocalDate;
  rows: FleetCalendarRow[];
  /** The owners of live boats, for the owner filter; empty for an outside broker (no owner names, PORTALS 5.1). */
  owners: { id: string; name: string; isHouse: boolean }[];
  /** May drag across a row to block days (boat:block). */
  canBlock: boolean;
  /** A free day, or a free boat, starts a trip there (trip:create); Finance only looks. */
  startsTrips: boolean;
  /** Where trips open and new ones start: "/admin/trips", or "/brokers/trips" in the broker portal. */
  tripsBase: string;
  /** Boat names open the boat page (admins); a broker's are names only. */
  opensBoats: boolean;
  /** Everything but the viewer's own trips reads Busy (a broker's Calendar, 5.1): the key says so. */
  othersBusy: boolean;
}
