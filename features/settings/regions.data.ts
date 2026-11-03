import "server-only";

import { db } from "@/database/client";
import { listRegionChoices, listRegions } from "@/features/settings/queries/regions.reads";
import { setRegionActiveSchema } from "@/features/settings/regions.validation";
import type { RegionChoice, RegionRow } from "@/features/settings/settings.types";
import * as settingsUseCases from "@/features/settings/use-cases";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { cachedFetch } from "@/shared/lib/utils/general-utils";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";

/**
 * Regions: the list every region picker offers from (public), and Settings >
 * Regions, where KOS runs trips, each on or off: admins read it
 * (settings:view), super admins switch them (settings:edit).
 */

/** The cache tag of the region list: the Regions switch expires it (updateTag). */
export const REGIONS_CACHE_TAG = "regions";

/**
 * Every region, on or off, in their order: what the region pickers choose
 * from (staff filters, the Log sheet, the boat form, the owner's listing, the
 * assistant). Public: region names aren't private. Cached across requests
 * for an hour, and expired at once when a region is turned on or off. A
 * picker offers pickableRegions of it (features/settings/domain/regions.ts).
 */
export async function getRegionChoices(): Promise<RegionChoice[]> {
  return cachedFetch("region-choices", () => listRegionChoices(db), { tags: [REGIONS_CACHE_TAG] });
}

export async function listRegionsForAdmin(): Promise<{ regions: RegionRow[]; canEdit: boolean }> {
  const me = await assertCan({ settings: ["view"] });
  return { regions: await listRegions(db), canEdit: can(me, { settings: ["edit"] }) };
}

/** Turns one region on or off. A region with live boats can't be turned off. */
export async function setRegionActive(raw: unknown): Promise<{ changed: boolean }> {
  const user = await assertCan({ settings: ["edit"] });
  const input = parseOrThrow(setRegionActiveSchema, raw);
  return runUseCase(settingsUseCases.setRegionActive, input, staffActor(user));
}
