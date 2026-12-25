import "server-only";

import { db } from "@/database/client";
import {
  countBoatsWithoutRegion,
  listRegionChoices,
  listRegions,
} from "@/features/settings/queries/regions.reads";
import { saveRegionSchema, setRegionActiveSchema } from "@/features/settings/regions.validation";
import type { RegionChoice, RegionsPage } from "@/features/settings/settings.types";
import * as settingsUseCases from "@/features/settings/use-cases";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { cachedFetch } from "@/shared/lib/utils/general-utils";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";

/**
 * Regions: the list every region picker offers from (public), and Settings >
 * Regions, where KOS runs trips: admins read it (settings:view), super
 * admins add, change and switch them (settings:edit).
 */

/** The cache tag of the region list: every change in Settings > Regions expires it (updateTag). */
export const REGIONS_CACHE_TAG = "regions";

/**
 * Every region, on or off, in their order: what the region pickers choose
 * from (staff filters, the Log sheet, the boat form, the owner's listing, the
 * assistant). Public: region names aren't private. Cached across requests
 * for an hour, and expired at once when a region changes. The cache outlives a
 * deploy, so its key changes when a row gains a field. A
 * picker offers pickableRegions of it (features/settings/domain/regions.ts).
 */
export async function getRegionChoices(): Promise<RegionChoice[]> {
  return cachedFetch("region-choices-2", () => listRegionChoices(db), {
    tags: [REGIONS_CACHE_TAG],
  });
}

/** What Settings > Regions shows. */
export async function getRegionsPage(): Promise<RegionsPage> {
  const me = await assertCan({ settings: ["view"] });
  const [regions, boatsWithoutRegion] = [await listRegions(db), await countBoatsWithoutRegion(db)];
  return { regions, boatsWithoutRegion, canEdit: can(me, { settings: ["edit"] }) };
}

/** Adds a region, or changes one's name, months or time zone (fixed once it has boats or trips). */
export async function saveRegion(raw: unknown): Promise<{ changed: boolean }> {
  const user = await assertCan({ settings: ["edit"] });
  const input = parseOrThrow(saveRegionSchema, raw);
  return runUseCase(settingsUseCases.saveRegion, input, staffActor(user));
}

/** Turns one region on or off. A region with live boats can't be turned off. */
export async function setRegionActive(raw: unknown): Promise<{ changed: boolean }> {
  const user = await assertCan({ settings: ["edit"] });
  const input = parseOrThrow(setRegionActiveSchema, raw);
  return runUseCase(settingsUseCases.setRegionActive, input, staffActor(user));
}
