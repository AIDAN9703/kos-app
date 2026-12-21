import type { BoardRow } from "@/features/trips/board.types";

/** What only the boat page (PORTALS 9.8) shows, beside the boat, rates, calendar and owner doors. */
export interface BoatPageExtras {
  /**
   * This calendar year on the boat's clock (boatFigures). What KOS keeps is
   * null for a viewer without trip:view-economics.
   */
  year: { trips: number; bookedCents: number; kosKeepsCents: number | null };
  /** The next open trips on the boat, soonest first. */
  nextTrips: BoardRow[];
  /** How many open trips it has from now on, in all. */
  nextTripsTotal: number;
  /**
   * A sale would move owner pay: an open trip still to start has owner pay
   * set on this boat (saleMovesOwnerPay). Moving it then needs
   * owner:move-boats, so Set owner isn't offered to a role without it.
   */
  saleMovesOwnerPay: boolean;
}
