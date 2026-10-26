import type { CaptainChoice } from "./domain/captain-fit";

export type { CaptainChoice, CaptainFit } from "./domain/captain-fit";

/** The captain picker for one trip boat (getCaptainChoices). Client-safe. */
export interface CaptainChoicesVM {
  tripBoatId: string;
  /** The boat's time in the trip's zone: "Sun, Nov 8 · 1:00 PM – 7:00 PM EST". */
  when: string;
  guestCount: number;
  /** Every active captain but the one on the boat: free first, then busy, then unlicensed. */
  choices: CaptainChoice[];
}
