import { SEE_COMMISSIONS, SEE_PAYOUTS } from "@/shared/lib/auth/money-access";
import type { PermissionRequest } from "@/shared/lib/auth/permissions";
import { MONEY_TABS, type MoneyTab } from "../money.types";

/**
 * What each of Money's tabs needs (staff roles spec, money behind money
 * permissions 9), the same as its door asks: To collect is every trip's
 * balance (trip:view-all), To pay is owner payouts (payout:view), Commissions
 * is every broker's (commission:view-all), Financials is KOS's economics
 * (trip:view-all and trip:view-economics). Each tab loads on its own, only
 * when the viewer holds its permission, so a missing one hides that tab and
 * never takes down the page.
 */
export const MONEY_TAB_ACCESS: Record<MoneyTab, PermissionRequest> = {
  collect: { trip: ["view-all"] },
  pay: SEE_PAYOUTS,
  commissions: SEE_COMMISSIONS,
  financials: { trip: ["view-all", "view-economics"] },
};

/** The tabs this viewer may open, in Money's order. `may` is the viewer's permission check. */
export function moneyTabsFor(may: (request: PermissionRequest) => boolean): MoneyTab[] {
  return MONEY_TABS.filter((tab) => may(MONEY_TAB_ACCESS[tab]));
}
