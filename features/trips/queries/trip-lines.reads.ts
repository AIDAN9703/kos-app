import { and, asc, eq, inArray } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { addOns, boatAddOns, tripCosts, tripLines } from "@/database/schema";
import type { TripCostRow, TripLineRow } from "../trip.types";
import { uniqueIds } from "./trip-sql";

/** The trip's lines in sort order, refund credits included. */
export async function getLines(q: Queryable, tripId: string): Promise<TripLineRow[]> {
  return q
    .select()
    .from(tripLines)
    .where(eq(tripLines.tripId, tripId))
    .orderBy(asc(tripLines.sortOrder), asc(tripLines.createdAt), asc(tripLines.id));
}

export async function getCosts(q: Queryable, tripId: string): Promise<TripCostRow[]> {
  return q
    .select()
    .from(tripCosts)
    .where(eq(tripCosts.tripId, tripId))
    .orderBy(asc(tripCosts.createdAt), asc(tripCosts.id));
}

/** A catalog add-on as priced for one boat (or the catalog default when the boat doesn't offer it). */
export interface AddOnPrice {
  addOnId: string;
  name: string;
  /** Null when neither the boat nor the catalog has a price. */
  priceCents: number | null;
  /** What one costs KOS: the boat's cost, else the catalog's default. */
  costCents: number | null;
  vendor: string | null;
  complimentary: boolean;
  active: boolean;
  /** The boat offers it (a boat_add_on row). False for the catalog alone. */
  offered: boolean;
}

/**
 * The catalog add-ons, priced for each boat: the boat's own price and cost
 * when it offers the add-on (boat_add_on), else the catalog's defaults. The
 * key is `${boatId}:${addOnId}`, plus `:${addOnId}` for the catalog alone.
 */
export async function getAddOnPrices(
  q: Queryable,
  addOnIds: string[],
  boatIds: string[]
): Promise<Map<string, AddOnPrice>> {
  const ids = uniqueIds(addOnIds);
  const out = new Map<string, AddOnPrice>();
  if (ids.length === 0) return out;
  const catalog = await q.select().from(addOns).where(inArray(addOns.id, ids));
  const boatsWanted = uniqueIds(boatIds);
  const offered =
    boatsWanted.length === 0
      ? []
      : await q
          .select()
          .from(boatAddOns)
          .where(and(inArray(boatAddOns.addOnId, ids), inArray(boatAddOns.boatId, boatsWanted)));
  for (const a of catalog) {
    const base: AddOnPrice = {
      addOnId: a.id,
      name: a.name,
      priceCents: a.defaultPriceCents,
      costCents: a.defaultCostCents,
      vendor: a.vendor,
      complimentary: false,
      active: a.isActive,
      offered: false,
    };
    out.set(`:${a.id}`, base);
    for (const boatId of boatsWanted) {
      const o = offered.find((x) => x.addOnId === a.id && x.boatId === boatId);
      out.set(
        `${boatId}:${a.id}`,
        o
          ? {
              ...base,
              priceCents: o.priceCents ?? a.defaultPriceCents,
              costCents: o.costCents ?? a.defaultCostCents,
              complimentary: o.isComplimentary,
              active: a.isActive && o.isActive,
              offered: true,
            }
          : base
      );
    }
  }
  return out;
}
