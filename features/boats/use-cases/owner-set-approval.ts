import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { OwnerApproval } from "@/shared/domain/values";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockBoat, updateBoatBookingColumns } from "../queries/boat-rates.writes";

/**
 * "Ask me before each booking" on the owner's Rates and rules (PORTALS 4.2,
 * 7.1): the OWNER role switches their boat between Ask and Pre-approved. A
 * KOS fleet boat is never asked, and an Instant Book boat stays pre-approved
 * (staff turn Instant Book off first). Applies to trips asked from now on.
 */
export const ownerSetApproval: UseCase<
  { boatId: string; ownerApproval: OwnerApproval },
  { changed: boolean }
> = async (ctx, input) => {
  const actor = ctx.actor;
  if (actor.kind !== "OWNER" || actor.role !== "OWNER") {
    throw new AccessDenied("Only the owner can change this.");
  }
  const boat = await lockBoat(ctx.tx, input.boatId);
  if (boat.ownerAccountId !== actor.ownerAccountId) throw new AccessDenied("That boat isn't yours.", 404);
  if (boat.ownerIsHouse) throw new AccessDenied("A KOS fleet boat is never asked.");
  if (input.ownerApproval === "ASK" && boat.instantBook) {
    throw new InvalidFields({
      ownerApproval: ["Instant Book is on for this boat, so it books without asking. Ask KOS to turn Instant Book off first."],
    });
  }

  const { before, after } = await updateBoatBookingColumns(ctx.tx, boat.id, {
    ownerApproval: input.ownerApproval,
  });
  if (after.ownerApproval === undefined) return { changed: false };
  await logEvent(ctx, {
    boatId: boat.id,
    ownerAccountId: boat.ownerAccountId,
    type: EVENT_TYPES.BOAT_SETTINGS_CHANGED,
    summary:
      input.ownerApproval === "ASK"
        ? `The owner asked to be asked before each booking on ${boat.name}`
        : `The owner pre-approved bookings on ${boat.name}`,
    before,
    after,
  });
  return { changed: true };
};
