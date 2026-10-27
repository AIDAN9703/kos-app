import type { BoardRow } from "@/features/trips/board.types";

/** What only the boat page (PORTALS 9.8) shows, beside the boat, rates, calendar and owner doors. */
export interface BoatPageExtras {
  /** This calendar year on the boat's clock (boatFigures). */
  year: { trips: number; bookedCents: number; kosKeepsCents: number };
  /** The next open trips on the boat, soonest first. */
  nextTrips: BoardRow[];
  /** How many open trips it has from now on, in all. */
  nextTripsTotal: number;
}
