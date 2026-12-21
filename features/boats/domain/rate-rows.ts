import type { RateUnit } from "@/shared/domain/values";
import { guestPriceFromNet, suggestedNetFromPrice, type Cents } from "@/shared/money";

/**
 * The boat page's rates (PORTALS 9.8, "Rates and money"), pure: each rate's
 * net, guest price and margin at a margin %, and Fill nets.
 */

/** A saved rate, as the rates editor's view model has it (BoatRateRow). */
export interface SavedRate {
  id: string;
  unit: RateUnit;
  quantity: number;
  label: string | null;
  ownerNetCents: Cents | null;
  guestPriceCents: Cents;
  /** False: the guest price follows the owner's net (rule 3.2). */
  guestPriceSetByStaff: boolean;
  isActive: boolean;
  /**
   * It has an owner's net, said when `ownerNetCents` is blank for a viewer
   * without trip:view-economics (BoatRateRow). Left out: the net says.
   */
  hasOwnerNet?: boolean;
}

export interface RateView {
  id: string;
  unit: RateUnit;
  quantity: number;
  label: string | null;
  netCents: Cents | null;
  guestCents: Cents;
  /** Typed by staff, so it stays when the net or the margin changes (rule 3.4). */
  setByHand: boolean;
  /** Guest price less the net; null without a net. */
  marginCents: Cents | null;
  bookable: boolean;
  /** An owner's boat with no net on the rate: it can't be quoted (PORTALS 9.8). */
  cantQuote: boolean;
}

/**
 * The rates at a margin %: the saved one, or one staff are trying before they
 * save it. A guest price that follows the net is worked out again from the
 * net (guestPriceFromNet); one set by hand stays as it is.
 */
export function rateViews(
  rates: readonly SavedRate[],
  o: { markupPercent: number; roundToCents: Cents; ownerIsHouse: boolean }
): RateView[] {
  return rates.map((r) => {
    const hasNet = r.hasOwnerNet ?? r.ownerNetCents !== null;
    const follows = !r.guestPriceSetByStaff && hasNet;
    // A net that's hidden from the viewer: the saved price, which followed it.
    const guestCents =
      follows && r.ownerNetCents !== null
        ? guestPriceFromNet(r.ownerNetCents, o.markupPercent, o.roundToCents)
        : r.guestPriceCents;
    return {
      id: r.id,
      unit: r.unit,
      quantity: r.quantity,
      label: r.label,
      netCents: r.ownerNetCents,
      guestCents,
      setByHand: !follows,
      marginCents: r.ownerNetCents === null ? null : guestCents - r.ownerNetCents,
      bookable: r.isActive,
      cantQuote: !o.ownerIsHouse && !hasNet,
    };
  });
}

/**
 * Fill nets from guest prices: every rate without a net gets the guest price
 * ÷ (1 + margin), rounded down to the step (suggestedNetFromPrice). A KOS
 * fleet boat has no owner net, so nothing is filled. Returns only the rates
 * that get one.
 */
export function fillNets(
  rates: readonly SavedRate[],
  o: { markupPercent: number; roundToCents: Cents; ownerIsHouse: boolean }
): { id: string; netCents: Cents }[] {
  if (o.ownerIsHouse) return [];
  return rates
    .filter((r) => r.ownerNetCents === null)
    .map((r) => ({
      id: r.id,
      netCents: suggestedNetFromPrice(r.guestPriceCents, o.markupPercent, o.roundToCents),
    }));
}

/**
 * The whole set of rates to save (saveBoatRates replaces the set), with the
 * new nets in. Guest prices staff set stay set; one that followed the net
 * still does. A rate that gets its first net keeps today's guest price, so
 * no price moves when nets are filled in.
 */
export function ratesToSave(
  rates: readonly SavedRate[],
  nets: ReadonlyMap<string, Cents>
): {
  id: string;
  unit: RateUnit;
  quantity: number;
  label: string | null;
  ownerNetCents: Cents | null;
  guestPriceCents: Cents | null;
  isActive: boolean;
}[] {
  return rates.map((r) => ({
    id: r.id,
    unit: r.unit,
    quantity: r.quantity,
    label: r.label,
    ownerNetCents: nets.get(r.id) ?? r.ownerNetCents,
    // A rate with no net before has no net to follow, whatever its flag says.
    guestPriceCents: r.guestPriceSetByStaff || r.ownerNetCents === null ? r.guestPriceCents : null,
    isActive: r.isActive,
  }));
}
