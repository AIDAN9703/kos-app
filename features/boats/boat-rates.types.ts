import type { RateFact } from "@/shared/money";

/** A boat's rate as the rates editor shows it (getRates' row). */
export type BoatRateRow = RateFact & {
  label: string | null;
  /** False: the guest price follows the owner's net (rule 3.2). */
  guestPriceSetByStaff: boolean;
  sortOrder: number;
};

/** The rates editor: the rates, and what a guest price from the net is worked out with. */
export interface BoatRatesEditorVM {
  boatId: string;
  rates: BoatRateRow[];
  markupPercent: number;
  /** KOS's own boat: no owner net. */
  ownerIsHouse: boolean;
  cleaningFeeCents: number | null;
  priceRoundingCents: number;
  serviceFeeBps: number;
}
