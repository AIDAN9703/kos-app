import "server-only";

import { cache } from "react";

import { db } from "@/database/client";
import { offeredSaveFor, withoutCosts } from "@/features/add-ons/add-on-costs";
import { boatService } from "@/features/boats/boat.service";
import type { MapPoint } from "@/features/boats/boat-place";
import { rateFor } from "@/features/boats/domain/boat-money";
import { assertRegionTakesNew } from "@/features/settings/use-cases";
import {
  createBoatSchema,
  updateBoatSchema,
  type BoatFilterInput,
} from "@/features/boats/boat.validation";
import type {
  BoatCard,
  BoatDetail,
  BoatForAdminSelect,
  MarketingBoat,
  PaginatedBoatsResponse,
  PublicBoat,
} from "@/features/boats/boat.types";
import type { RegionId } from "@/shared/domain/values";
import { EDIT_MARGIN, EDIT_RATES, SEE_ECONOMICS } from "@/shared/lib/auth/money-access";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { cachedFetch, isUuid } from "@/shared/lib/utils/general-utils";
import { allInFromCents } from "@/shared/money";

/**
 * Boats data layer: the only way pages, API routes and server actions read or
 * change a boat's listing. Each function checks who's asking and returns the
 * narrowest shape for them (boat.types.ts):
 *
 * - Public: active boats only, public columns, active rates without owner nets.
 * - Staff pickers (boat:view, admins and brokers): picker fields.
 * - Marketing (marketing:send): active boats, what their pages say of them.
 * - Fleet management (boat:edit / boat:delete, admins): everything, but the
 *   markup, the owner's nets and the add-ons' costs and vendors are blank
 *   without trip:view-economics, and an add-on's cost changes only with
 *   boat:edit-rates (EDIT_MARGIN): anyone else's save keeps the stored one.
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
    fromCents: allInFromCents({ rates, cleaningFeeCents: boat.cleaningFeeCents, serviceFeeBps }),
    boatAddOns,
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

// ========================================
// MARKETING (marketing:send)
// ========================================

/** Every active boat, by name: what a post or a campaign may say of it, and its photos. */
export async function getBoatsForMarketing(): Promise<MarketingBoat[]> {
  await assertCan({ marketing: ["send"] });
  return boatService.getMarketingBoats();
}

// ========================================
// FLEET MANAGEMENT (boat:edit, boat:delete)
// ========================================

export async function listBoats(filters?: BoatFilterInput): Promise<PaginatedBoatsResponse> {
  await assertCan({ boat: ["edit"] });
  return boatService.getAllBoats(filters);
}

/** Everything about a boat, active or not (its money blank without trip:view-economics). */
async function readBoatDetail(id: string): Promise<BoatDetail | null> {
  const me = await assertCan({ boat: ["edit"] });
  const detail = isUuid(id) ? await boatService.getBoatDetail(id) : null;
  if (!detail || can(me, SEE_ECONOMICS)) return detail;
  return {
    ...detail,
    markupPercent: null,
    rates: detail.rates.map((r) => rateFor(r, false)),
    boatAddOns: detail.boatAddOns.map(withoutCosts),
  };
}

/** One read per request: the page and its tab title share it. */
export const getBoatDetail = cache(readBoatDetail);

/** Where the region's other live boats are kept, to check this boat's map point against (placeWarning). */
export async function getRegionPoints(
  boatId: string,
  regionId: RegionId | null
): Promise<MapPoint[]> {
  await assertCan({ boat: ["edit"] });
  return regionId ? boatService.getRegionPoints(regionId, boatId) : [];
}

/**
 * A new boat from the New boat sheet, hidden until staff finish it on its
 * boat page and turn it on. A region that is switched off, or isn't there,
 * takes no new boats.
 */
export async function createBoat(raw: unknown): Promise<{ id: string }> {
  await assertCan({ boat: ["edit"] });
  const input = parseOrThrow(createBoatSchema, raw);
  await assertRegionTakesNew(db, input.regionId, "boats", "staff");
  return boatService.createBoat(input);
}

/**
 * The boat's listing details and add-ons. Without EDIT_MARGIN each offered
 * add-on's cost is left out of the save, and without EDIT_RATES its own
 * guest price and "Included at no charge" (the rate card): one already
 * offered keeps its own, a new one takes the catalog's, charged.
 */
export async function updateBoat(id: string, raw: unknown): Promise<void> {
  const me = await assertCan({ boat: ["edit"] });
  const input = parseOrThrow(updateBoatSchema, raw);
  if (!isUuid(id)) throw new AccessDenied("That boat doesn't exist.", 404);
  const { boatAddOns } = input;
  await boatService.updateBoat(
    id,
    boatAddOns === undefined
      ? input
      : {
          ...input,
          boatAddOns: offeredSaveFor(boatAddOns, {
            prices: can(me, EDIT_RATES),
            costs: can(me, EDIT_MARGIN),
          }),
        }
  );
}

export async function deleteBoat(id: string): Promise<void> {
  await assertCan({ boat: ["delete"] });
  if (!isUuid(id)) throw new AccessDenied("That boat doesn't exist.", 404);
  await boatService.deleteBoat(id);
}
