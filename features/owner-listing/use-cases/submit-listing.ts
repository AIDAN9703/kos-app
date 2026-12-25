import { lockBoat } from "@/features/boats/queries/boat-rates.writes";
import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getListingPlace } from "../queries/listing.reads";
import { markListingSubmitted } from "../queries/listing.writes";

/**
 * The OWNER of a self-listed boat sends the finished listing to the KOS
 * team. There's no review queue (rule 3.4): staff get a notice, then set the
 * margin and turn it on in the boat form; it stays off the site until then.
 * The notice says where the boat is, and when that's outside KOS's regions:
 * the owner was told the team will be in touch, and it can't go live without one.
 * Logged as boat.settings_changed (the listing status). The door checks it's
 * the person's own self-listed boat and that nothing is missing.
 */
export const submitListing: UseCase<{ boatId: string }, void> = async (ctx, input) => {
  const actor = ctx.actor;
  if (actor.kind !== "OWNER" || actor.role !== "OWNER") {
    throw new AccessDenied("Only the boat's owner can send the listing to KOS.");
  }
  const boat = await lockBoat(ctx.tx, input.boatId);
  if (boat.ownerAccountId !== actor.ownerAccountId) {
    throw new AccessDenied("That listing isn't yours or no longer exists.", 404);
  }
  if (!(await markListingSubmitted(ctx.tx, boat.id, ctx.now))) {
    throw new ConflictError("This listing is already with the KOS team.");
  }
  const place = await getListingPlace(ctx.tx, boat.id);
  const resent = boat.listingStatus === "CHANGES_REQUESTED";
  const eventId = await logEvent(ctx, {
    boatId: boat.id,
    ownerAccountId: boat.ownerAccountId,
    type: EVENT_TYPES.BOAT_SETTINGS_CHANGED,
    summary: resent
      ? `The owner sent ${boat.name} back to KOS with the changes`
      : `The owner sent ${boat.name} to KOS to set up`,
    before: { listingStatus: boat.listingStatus },
    after: { listingStatus: "IN_REVIEW" },
  });
  ctx.after(() =>
    alertTeam({
      kind: "listing_submitted",
      subject: resent
        ? `${boat.name}: an owner listing sent back with changes`
        : `${boat.name}: a new owner listing to set up`,
      heading: resent
        ? `The owner of ${boat.name} made the changes and sent it back`
        : `The owner of ${boat.name} sent their listing to KOS`,
      lines: [
        { label: "Boat", value: boat.name },
        { label: "Leaves from", value: place.locationLabel },
        {
          label: "Region",
          value: place.regionName ?? "Another location (not one of KOS's regions)",
        },
      ],
      note: place.regionName
        ? "Check the details, set the margin and turn it on in the boat form. It stays off the site until then."
        : "The boat is outside KOS's regions, and the owner was told the team will be in touch. It needs a region before it can go live: a super admin adds one in Settings > Regions, then it's picked on the boat's page. It stays off the site until then.",
      link: `/admin/boats/${boat.id}`,
      dedupeKey: `team:listing_submitted:${boat.id}:${eventId}`,
    })
  );
};
