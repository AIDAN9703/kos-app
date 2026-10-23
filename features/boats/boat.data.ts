import "server-only";

import { cache } from "react";

import { boatService } from "@/features/boats/boat.service";
import {
  createBoatSchema,
  updateBoatSchema,
  type BoatFilterInput,
} from "@/features/boats/boat.validation";
import type {
  BoatCard,
  BoatDetail,
  BoatForAdminSelect,
  BoatTier,
  PaginatedBoatsResponse,
  PublicBoat,
} from "@/features/boats/boat.types";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { cachedFetch, isUuid } from "@/shared/lib/utils/general-utils";
import { allInFromCents } from "@/shared/money";

/**
 * Boats data layer: the only way pages, API routes and server actions read or
 * change a boat's listing. Each function checks who's asking and returns the
 * narrowest shape for them (boat.types.ts):
 *
 * - Public: active boats only, public columns, active rates without owner nets.
 * - Staff pickers (boat:view, admins and brokers): picker fields.
 * - Fleet management (boat:edit / boat:delete, admins): everything.
 *
 * Rates and booking settings are saved through boat-rates.data.ts.
 */

/** Cache tag on the public boat listings; every boat write refreshes it. */
export const PUBLIC_BOATS_TAG = "public-boats";

// ========================================
// PUBLIC
// ========================================

/** An active boat for its listing page and the booking flow, or null. */
export const getPublicBoat = cache(async (id: string): Promise<PublicBoat | null> => {
  if (!isUuid(id)) return null;
  const boat = await boatService.getActiveBoat(id);
  if (!boat) return null;
  const [rates, boatAddOns, serviceFeeBps] = [
    await boatService.getActiveRates([id]),
    await boatService.getOfferedAddOns(id),
    await boatService.serviceFeeBps(),
  ];
  return {
    ...boat,
    rates: boatService.publicRates(rates),
    fromCents: allInFromCents({ rates, cleaningFeeCents: boat.cleaningFeeCents, serviceFeeBps }),
    boatAddOns,
    pricingTiers: boatService.tiersFrom(rates).sort((a, b) => a.hours - b.hours),
    cleaningFee: boat.cleaningFeeCents == null ? null : boat.cleaningFeeCents / 100,
    depositAmount: null,
    currency: "USD",
  };
});

/** The home page's featured fleet. */
export function getFeaturedBoats(): Promise<BoatCard[]> {
  return cachedFetch("featured-boats", () => boatService.getFeaturedCards(), {
    tags: [PUBLIC_BOATS_TAG],
  });
}

/** Boats offered for term charters (the term charters page). */
export function getTermCharterBoats(): Promise<BoatCard[]> {
  return cachedFetch("term-charter-boats", () => boatService.getTermCharterCards(9), {
    tags: [PUBLIC_BOATS_TAG],
  });
}

/** Ids of listed boats, for the sitemap and pre-rendering. */
export function getPublicBoatIds(options?: { featuredOnly?: boolean }): Promise<string[]> {
  return boatService.getActiveBoatIds(options);
}

// ========================================
// STAFF PICKERS (boat:view)
// ========================================

export async function getBoatsForPicker(search?: string): Promise<BoatForAdminSelect[]> {
  await assertCan({ boat: ["view"] });
  return boatService.getBoatsForAdminSelect(search);
}

export async function getBoatForPicker(id: string): Promise<BoatForAdminSelect | null> {
  await assertCan({ boat: ["view"] });
  return isUuid(id) ? boatService.getBoatForAdminSelect(id) : null;
}

/**
 * @deprecated The old booking screens' tiers (dollars), from boat_rate:
 * one boat's, or every boat's when none is given. Wave 4 deletes the callers.
 */
export async function getBoatTiers(boatId?: string): Promise<BoatTier[]> {
  await assertCan({ boat: ["view"] });
  if (boatId !== undefined && !isUuid(boatId)) return [];
  return boatService.getActiveTiers(boatId ? [boatId] : undefined);
}

// ========================================
// FLEET MANAGEMENT (boat:edit, boat:delete)
// ========================================

export async function listBoats(filters?: BoatFilterInput): Promise<PaginatedBoatsResponse> {
  await assertCan({ boat: ["edit"] });
  return boatService.getAllBoats(filters);
}

/** Everything about a boat, active or not. */
export async function getBoatDetail(id: string): Promise<BoatDetail | null> {
  await assertCan({ boat: ["edit"] });
  return isUuid(id) ? boatService.getBoatDetail(id) : null;
}

/** A new boat, hidden until staff set its region and rates and turn it on. */
export async function createBoat(raw: unknown): Promise<{ id: string }> {
  const input = parseOrThrow(createBoatSchema, raw);
  await assertCan({ boat: ["edit"] });
  return boatService.createBoat(input);
}

/** The boat's listing details and add-ons. */
export async function updateBoat(id: string, raw: unknown): Promise<void> {
  const input = parseOrThrow(updateBoatSchema, raw);
  await assertCan({ boat: ["edit"] });
  if (!isUuid(id)) throw new AccessDenied("That boat doesn't exist.", 404);
  await boatService.updateBoat(id, input);
}

export async function deleteBoat(id: string): Promise<void> {
  await assertCan({ boat: ["delete"] });
  if (!isUuid(id)) throw new AccessDenied("That boat doesn't exist.", 404);
  await boatService.deleteBoat(id);
}
