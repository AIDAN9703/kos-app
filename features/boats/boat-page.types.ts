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
  /** It's hidden, and its owner took it off the site (getHiddenBy). */
  hiddenByOwner: boolean;
}
