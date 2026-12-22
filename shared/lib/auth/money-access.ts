import type { PermissionRequest } from "./permissions";

/**
 * The money permissions behind the staff doors (staff roles spec, "Money
 * behind money permissions"). A door blanks a money field for a viewer
 * without the permission that goes with it, and a field it blanks keeps its
 * stored value when that viewer saves: the door drops it from what's saved,
 * or refuses the change when the field was asked for on purpose. Super
 * admins hold every one of these; admins every one but the company's own
 * money (SEE_COMPANY); Finance every one that sees (economics, payouts,
 * commissions, company) and none that changes (EDIT_RATES, EDIT_MARGIN,
 * EDIT_CAPTAIN_COST); Operations and Marketing none. Pure: doors, use cases
 * and pages share them; doors ask with `can(me, …)` so tests can withhold one.
 */

/**
 * KOS's economics: owner nets and owner pay, the markup and margins, what an
 * add-on costs KOS and who sells it, a captain's usual trip cost, and what
 * KOS keeps. The guest's side (prices, what they paid, their balance) isn't.
 */
export const SEE_ECONOMICS: PermissionRequest = { trip: ["view-economics"] };

/**
 * Change what sets KOS's margin on a boat: its rates and owner nets, the
 * markup, the cleaning fee, and add-on costs and vendors.
 */
export const EDIT_RATES: PermissionRequest = { boat: ["edit-rates"] };

/**
 * Change owner nets and add-on costs: boat:edit-rates, and seeing them too,
 * because their forms send every one back at once (a blank one would be
 * written over the stored one). Without it, a door leaves them out of what
 * it saves, or refuses.
 */
export const EDIT_MARGIN: PermissionRequest = {
  boat: ["edit-rates"],
  trip: ["view-economics"],
};

/** Change a captain's usual trip cost: KOS's economics, as a trip's costs (setTripCosts). */
export const EDIT_CAPTAIN_COST: PermissionRequest = { trip: ["edit", "view-economics"] };

/** How an owner is paid (Zelle, bank, what waits for approval) and their payouts. */
export const SEE_PAYOUTS: PermissionRequest = { payout: ["view"] };

/** Broker rates and Zelle, what brokers are owed and were paid. */
export const SEE_COMMISSIONS: PermissionRequest = { commission: ["view-all"] };

/** Money not tied to a trip: other income, overhead, the company take. */
export const SEE_COMPANY: PermissionRequest = { company: ["view"] };

/**
 * What money a viewer may see, worked out once: KOS's economics, owner
 * payouts, broker commissions, the company's own money. Admins hold the
 * first three; super admins and Finance all four.
 */
export interface MoneyLens {
  economics: boolean;
  payouts: boolean;
  commissions: boolean;
  company: boolean;
}

/**
 * The lens from a permission check: `(r) => can(me, r)` in a door, or the
 * portal's (portalCan) on a page that shows the broker portal's view.
 */
export function moneyLens(holds: (request: PermissionRequest) => boolean): MoneyLens {
  return {
    economics: holds(SEE_ECONOMICS),
    payouts: holds(SEE_PAYOUTS),
    commissions: holds(SEE_COMMISSIONS),
    company: holds(SEE_COMPANY),
  };
}
