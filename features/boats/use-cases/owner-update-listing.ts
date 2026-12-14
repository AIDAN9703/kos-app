import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { updateBoatListingColumns, type OwnerListingPatch } from "../queries/boat-listing.writes";
import { lockBoat, updateBoatBookingColumns } from "../queries/boat-rates.writes";

/** How the boat's timeline names each field the owner changed. */
const FIELD_WORDS: Record<keyof OwnerListingPatch | "insuranceExpiry", string> = {
  description: "description",
  category: "type",
  lengthFt: "length",
  sleeps: "sleeps",
  bathrooms: "heads",
  features: "features",
  safetyEquipment: "safety equipment",
  mainImage: "photos",
  galleryImages: "photos",
  insuranceInfo: "insurance details",
  insuranceDocumentUrl: "insurance policy",
  insuranceExpiry: "insurance end date",
};

/**
 * The boat's owner account (owners and managers, rule 3.4 and PORTALS 4.2)
 * edits its listing: photos, description, specs, features and insurance, on
 * any boat it owns, KOS-managed ones included. Changes go live at once;
 * there's no review queue. The change is logged on the boat's timeline
 * (boat.owner_listing_changed), which is the team's notice.
 * Returns changed: false when nothing differed.
 */
export const ownerUpdateListing: UseCase<
  { boatId: string; patch: OwnerListingPatch & { insuranceExpiry?: Date | null } },
  { changed: boolean }
> = async (ctx, input) => {
  const actor = ctx.actor;
  if (actor.kind !== "OWNER")
    throw new AccessDenied("Only the boat's owner can edit its listing here.");
  const boat = await lockBoat(ctx.tx, input.boatId);
  if (boat.ownerAccountId !== actor.ownerAccountId)
    throw new AccessDenied("That boat isn't yours.", 404);

  const { insuranceExpiry, ...listing } = input.patch;
  if (
    listing.lengthFt !== undefined &&
    (!Number.isInteger(listing.lengthFt) || listing.lengthFt < 1)
  ) {
    throw new InvalidFields({ lengthFt: ["Enter the length in whole feet."] });
  }
  // The photos dialog sends the cover and the gallery together.
  const photosAfter = [listing.mainImage, ...(listing.galleryImages ?? [])].filter(Boolean);
  if (
    boat.active &&
    listing.mainImage !== undefined &&
    listing.galleryImages !== undefined &&
    photosAfter.length === 0
  ) {
    throw new InvalidFields({ photos: ["A live boat keeps at least one photo."] });
  }

  const main = await updateBoatListingColumns(ctx.tx, boat.id, listing);
  const dated =
    insuranceExpiry !== undefined
      ? await updateBoatBookingColumns(ctx.tx, boat.id, { insuranceExpiry })
      : { before: {}, after: {} };
  const before = { ...main.before, ...dated.before };
  const after = { ...main.after, ...dated.after };
  const fields = Object.keys(after) as (keyof typeof FIELD_WORDS)[];
  if (fields.length === 0) return { changed: false };

  const words = [...new Set(fields.map((f) => FIELD_WORDS[f]))];
  await logEvent(ctx, {
    boatId: boat.id,
    ownerAccountId: boat.ownerAccountId,
    type: EVENT_TYPES.BOAT_OWNER_LISTING_CHANGED,
    summary: `The owner changed the ${words.join(", ")} on ${boat.name}`,
    before,
    after,
    data: { fields },
  });
  return { changed: true };
};
