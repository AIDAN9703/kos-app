import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boatRates, boats } from "@/database/schema";
import type { RegionId } from "@/shared/domain/values";
import type { RateFact } from "@/shared/money";
import { getHiddenBy, type HiddenBy } from "./boat-visibility.reads";

/** A boat's rate as the rates editor and the pricing rules read it. */
export type BoatRate = RateFact & {
  label: string | null;
  guestPriceSetByStaff: boolean;
  sortOrder: number;
};

/** Hours, then days, then weeks. */
const UNIT_ORDER = sql`case ${boatRates.unit} when 'HOUR' then 0 when 'DAY' then 1 else 2 end`;

/**
 * The boat's rates in the order staff set them, then by length. Active ones
 * only, unless `includeInactive` (the editor shows every rate).
 */
export async function getRates(
  q: Queryable,
  boatId: string,
  o: { includeInactive?: boolean } = {}
): Promise<BoatRate[]> {
  return q
    .select({
      id: boatRates.id,
      unit: boatRates.unit,
      quantity: boatRates.quantity,
      guestPriceCents: boatRates.guestPriceCents,
      ownerNetCents: boatRates.ownerNetCents,
      isActive: boatRates.isActive,
      label: boatRates.label,
      guestPriceSetByStaff: boatRates.guestPriceSetByStaff,
      sortOrder: boatRates.sortOrder,
    })
    .from(boatRates)
    .where(
      and(
        eq(boatRates.boatId, boatId),
        o.includeInactive ? undefined : eq(boatRates.isActive, true)
      )
    )
    .orderBy(asc(boatRates.sortOrder), UNIT_ORDER, asc(boatRates.quantity), asc(boatRates.id));
}

/** Where a boat stands, for a change to several at once. */
export interface BoatState {
  name: string;
  regionId: RegionId | null;
  active: boolean;
  /** An owner's listing staff haven't turned on yet. */
  awaitingSetup: boolean;
  /** Who took it off the site, when that matters (getHiddenBy). */
  hiddenBy: HiddenBy | null;
  hasRate: boolean;
}

/** These boats' states, by id (an id with no boat is left out). */
export async function getBoatStates(
  q: Queryable,
  boatIds: readonly string[]
): Promise<Map<string, BoatState>> {
  if (boatIds.length === 0) return new Map();
  const rows = await q
    .select({
      id: boats.id,
      name: boats.name,
      regionId: boats.regionId,
      active: boats.active,
      listingStatus: boats.listingStatus,
      // Named by hand: in a one-table select Drizzle leaves the table off, and "id" would be the rate's.
      hasRate: sql<boolean>`exists (
        select 1 from boat_rate r where r.boat_id = "boat"."id" and r.is_active
           and r.guest_price_cents > 0)`,
    })
    .from(boats)
    .where(inArray(boats.id, [...boatIds]));
  const hiddenBy = await getHiddenBy(q, boatIds);
  return new Map(
    rows.map(({ id, listingStatus, ...boat }) => [
      id,
      {
        ...boat,
        awaitingSetup: !boat.active && listingStatus !== "APPROVED",
        hiddenBy: hiddenBy.get(id) ?? null,
      },
    ])
  );
}
