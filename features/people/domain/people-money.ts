import type { BrokerPanelVM } from "@/features/commissions/commissions.types";
import type { PeopleListItem, PersonCaptain } from "../people.types";

/**
 * The money on People and the person page, by the viewer's permissions
 * (staff roles spec, money behind money permissions 6 and 8). Pure: the
 * people door works out what the viewer holds and these blank the rest.
 * - A captain's usual trip cost is KOS's economics (trip:view-economics to
 *   see it, trip:edit with it to change it, as a trip's costs).
 * - A broker's rate, Zelle, owed and paid need commission:view-all; what
 *   isn't money (their clients, whether the record earns) stays.
 */

/** The usual trip cost as this viewer may have it. */
export function captainTripCost(
  cents: number | null,
  may: { see: boolean; edit: boolean }
): Pick<PersonCaptain, "defaultTripCostCents" | "tripCost"> {
  if (!may.see) return { defaultTripCostCents: null, tripCost: "hidden" };
  return { defaultTripCostCents: cents, tripCost: may.edit ? "edit" : "read" };
}

type BrokerInfo = NonNullable<PeopleListItem["brokerInfo"]>;

/** A People row's broker numbers: the rate, owed and paid blank without commission:view-all. */
export function brokerInfoFor(info: BrokerInfo, commissions: boolean): BrokerInfo {
  if (commissions) return info;
  return { ...info, commissionBps: null, owedCents: null, paidThisYearCents: null };
}

/**
 * The person page's Broker panel without commission:view-all: no rate,
 * Zelle, owed or paid (`money` false says they're hidden, not unset). Whether
 * it shows, why a record doesn't earn, and the clients stay.
 */
export function brokerPanelFor(panel: BrokerPanelVM, commissions: boolean): BrokerPanelVM {
  if (commissions) return panel;
  return {
    ...panel,
    money: false,
    rateBps: null,
    zelleContact: null,
    totals: null,
    owedCents: null,
    owedLine: null,
    paidThisYearCents: null,
  };
}
