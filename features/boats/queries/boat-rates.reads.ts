import { and, asc, eq, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boatRates } from "@/database/schema";
import type { RateFact } from "@/shared/money";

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
