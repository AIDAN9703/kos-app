import { logEvent } from "@/features/history/log";
import {
  freeRegionId,
  regionIdFrom,
  seasonWords,
  timezoneLock,
  timezoneWords,
} from "@/features/settings/domain/regions";
import {
  countRegionUse,
  getRegionIdsAndNextOrder,
} from "@/features/settings/queries/regions.reads";
import { insertRegion, lockRegion, updateRegion } from "@/features/settings/queries/regions.writes";
import type { RegionSeason } from "@/features/settings/settings.types";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RegionId } from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";

export interface SaveRegionInput extends RegionSeason {
  /** Null adds a region. */
  regionId: RegionId | null;
  name: string;
  /** IANA, e.g. America/New_York. */
  timezone: string;
}

/**
 * Adds a region, or changes its name, months and time zone (settings:edit, so super admins only),
 * logged as settings.changed. Its id is made once from its first name and stays when it's renamed.
 * A region that holds a boat or a trip keeps its time zone (timezoneLock). A new one starts on.
 */
export const saveRegion: UseCase<
  SaveRegionInput,
  { regionId: RegionId; changed: boolean }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { settings: ["edit"] });
  const { actorUserId } = actorFields(ctx.actor);
  if (!actorUserId) throw new AccessDenied("Settings are changed by a signed-in admin.");
  const next = {
    name: input.name,
    timezone: input.timezone,
    seasonFrom: input.seasonFrom,
    seasonTo: input.seasonTo,
  };

  if (input.regionId === null) {
    const base = regionIdFrom(input.name);
    if (!base) throw new InvalidFields({ name: ["Use letters in the name."] });
    const { ids, nextOrder } = await getRegionIdsAndNextOrder(ctx.tx);
    const id = freeRegionId(base, ids);
    await insertRegion(ctx.tx, { id, ...next, sortOrder: nextOrder });
    await logEvent(ctx, {
      subjectUserId: actorUserId,
      type: EVENT_TYPES.SETTINGS_CHANGED,
      summary: `Settings changed: ${input.name} added to the regions`,
      after: { region: id, ...next },
    });
    return { regionId: id, changed: true };
  }

  const region = await lockRegion(ctx.tx, input.regionId);
  if (!region) throw new AccessDenied("There's no region by that name.", 404);
  if (region.timezone !== input.timezone) {
    const lock = timezoneLock(await countRegionUse(ctx.tx, region.id));
    if (lock) throw new InvalidFields({ timezone: [lock] }, lock);
  }
  const what = [
    region.name !== next.name && `renamed ${next.name}`,
    region.timezone !== next.timezone && timezoneWords(next.timezone),
    (region.seasonFrom !== next.seasonFrom || region.seasonTo !== next.seasonTo) &&
      `season: ${seasonWords(next)}`,
  ].filter(Boolean);
  if (what.length === 0) return { regionId: region.id, changed: false };

  await updateRegion(ctx.tx, region.id, next);
  const { name, timezone, seasonFrom, seasonTo } = region;
  await logEvent(ctx, {
    subjectUserId: actorUserId,
    type: EVENT_TYPES.SETTINGS_CHANGED,
    summary: `Settings changed: ${region.name}, ${what.join(", ")}`,
    before: { region: region.id, name, timezone, seasonFrom, seasonTo },
    after: { region: region.id, ...next },
  });
  return { regionId: region.id, changed: true };
};
