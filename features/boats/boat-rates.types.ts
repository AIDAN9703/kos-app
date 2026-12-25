import type { RateFact } from "@/shared/money";

/** A boat's rate as the rates editor shows it (getRates' row). */
export type BoatRateRow = RateFact & {
  label: string | null;
  /** False: the guest price follows the owner's net (rule 3.2). */
  guestPriceSetByStaff: boolean;
  sortOrder: number;
  /**
   * The rate has an owner's net, said even when `ownerNetCents` is blank for
   * a viewer without trip:view-economics (rateFor).
   */
  hasOwnerNet: boolean;
};

/** The rates editor: the rates, and what a guest price from the net is worked out with. */
export interface BoatRatesEditorVM {
  boatId: string;
  /** Each rate's owner's net is blank without `economics`. */
  rates: BoatRateRow[];
  /** The margin on the owner's net; null for a viewer without trip:view-economics. */
  markupPercent: number | null;
  /** KOS's own boat: no owner net. */
  ownerIsHouse: boolean;
  /** What guests pay for cleaning (part of the guest's price, so shown to anyone here). */
  cleaningFeeCents: number | null;
  priceRoundingCents: number;
  serviceFeeBps: number;
  /** The viewer sees owner nets, the margin and each rate's margin (trip:view-economics). */
  economics: boolean;
  /** The viewer may change the rates, the margin and the cleaning fee (boat:edit-rates). */
  canEditRates: boolean;
}

/** What a change to several boats did (a region, putting them live): how many changed, and why the others didn't. */
export interface BoatsChangeResult {
  /** Boats that were already so aren't counted. */
  changed: number;
  failed: { boatId: string; name: string; error: string }[];
}
