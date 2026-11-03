import { logEvent } from "@/features/history/log";
import { regionOffBlocker } from "@/features/settings/domain/regions";
import { countLiveBoats } from "@/features/settings/queries/regions.reads";
import { lockRegion, setRegionActiveRow } from "@/features/settings/queries/regions.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RegionId } from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";

export interface SetRegionActiveInput {
  regionId: RegionId;
  active: boolean;
}

/**
 * Turns a region on or off (settings:edit, so super admins only), logged as
 * settings.changed on the super admin who did it. A region with live boats stays
 * on: they'd fall out of the lists that read active regions. Asking for what
 * the region already is changes nothing and logs nothing.
 */
export const setRegionActive: UseCase<SetRegionActiveInput, { changed: boolean }> = async (ctx, input) => {
  requireActorCan(ctx.actor, { settings: ["edit"] });
  const { actorUserId } = actorFields(ctx.actor);
  if (!actorUserId) throw new AccessDenied("Settings are changed by a signed-in admin.");

  const region = await lockRegion(ctx.tx, input.regionId);
  if (!region) throw new AccessDenied("There's no region by that name.", 404);
  if (region.isActive === input.active) return { changed: false };

  if (!input.active) {
    const blocker = regionOffBlocker({ name: region.name, liveBoatCount: await countLiveBoats(ctx.tx, region.id) });
    if (blocker) throw new UserFacingError(blocker, 409);
  }

  await setRegionActiveRow(ctx.tx, region.id, input.active);
  await logEvent(ctx, {
    subjectUserId: actorUserId,
    type: EVENT_TYPES.SETTINGS_CHANGED,
    summary: `Settings changed: ${region.name} turned ${input.active ? "on" : "off"}`,
    before: { region: region.id, isActive: region.isActive },
    after: { region: region.id, isActive: input.active },
  });
  return { changed: true };
};
