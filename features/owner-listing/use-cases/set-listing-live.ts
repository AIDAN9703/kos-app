import { placeLabel } from "@/features/boats/boat-place";
import { lockBoat, updateBoatBookingColumns } from "@/features/boats/queries/boat-rates.writes";
import { getHiddenBy } from "@/features/boats/queries/boat-visibility.reads";
import { logEvent } from "@/features/history/log";
import { assertRegionTakesNew } from "@/features/settings/use-cases";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";

/**
 * The owner takes a listing KOS turned on off the site, or puts it back, with the checks staff
 * have (a region that takes boats, somewhere it leaves from). One the KOS team took off stays off
 * until the team puts it back. Logged as boat.settings_changed, which is how each side knows who
 * hid it (getHiddenBy). The door checks it's the person's own self-listed boat.
 */
export const setListingLive: UseCase<{ boatId: string; live: boolean }, void> = async (
  ctx,
  { boatId, live }
) => {
  const actor = ctx.actor;
  if (actor.kind !== "OWNER") {
    throw new AccessDenied("Only the boat's owner can hide or show the listing.");
  }
  const boat = await lockBoat(ctx.tx, boatId);
  if (boat.ownerAccountId !== actor.ownerAccountId) {
    throw new AccessDenied("That listing isn't yours or no longer exists.", 404);
  }
  if (boat.listingStatus !== "APPROVED") {
    throw new ConflictError(
      live
        ? "The KOS team turns a new listing on. Ask the team if it's been a while."
        : "Only a listing the KOS team has turned on can be hidden."
    );
  }
  if (boat.active === live) return;
  if (live) {
    if ((await getHiddenBy(ctx.tx, [boat.id])).get(boat.id) === "TEAM") {
      throw new ConflictError(
        "The KOS team took this boat off the site. Contact us to put it back."
      );
    }
    if (boat.regionId === null) {
      throw new ConflictError("The boat needs a region before it goes live. Contact the KOS team.");
    }
    if (!placeLabel(boat.locationLabel)) {
      throw new ConflictError("Set where the boat leaves from before it goes live.");
    }
    await assertRegionTakesNew(ctx.tx, boat.regionId, "boats", "public");
  }
  const { before, after } = await updateBoatBookingColumns(ctx.tx, boat.id, { active: live });
  await logEvent(ctx, {
    boatId: boat.id,
    ownerAccountId: boat.ownerAccountId,
    type: EVENT_TYPES.BOAT_SETTINGS_CHANGED,
    summary: live
      ? `The owner put ${boat.name} back on the site`
      : `The owner took ${boat.name} off the site`,
    before,
    after,
  });
};
