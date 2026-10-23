import { busyWindow } from "@/features/availability/domain/busy-window";
import type { BoatBookingPatch } from "@/features/boats/queries/boat-rates.writes";
import { updateBoatBookingSettings } from "@/features/boats/use-cases/update-boat-booking-settings";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, SlotTakenError } from "@/shared/lib/errors";
import { trySavepoint, type UseCase } from "@/shared/lib/use-case";
import { findBusyConflicts, getBoatCalendarFacts } from "../queries/busy-time.reads";
import { lockBlocksToRepad, setBlockBusyUntil } from "../queries/busy-time.writes";
import { BLOCK_LABELS, formatLocalRange } from "./busy-steps";

/**
 * Re-pads the boat's blocks to its turnaround now: busy_until = ends_at +
 * turnaround, as every busy row is padded (rule 10.1). Only blocks that still
 * guard time are touched; trips are re-padded by updateBoatBookingSettings.
 * A block that would now run into the next row refuses the change with
 * SlotTakenError, naming what it clashes with. Staff with boat:edit.
 * Returns the blocks that moved.
 */
export const repadBoatBlocks: UseCase<{ boatId: string }, { blockIds: string[] }> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { boat: ["edit"] });
  const boat = await getBoatCalendarFacts(ctx.tx, input.boatId);
  if (!boat) throw new AccessDenied("That boat isn't there.", 404);

  const blocks = await lockBlocksToRepad(ctx.tx, boat.boatId, ctx.now, boat.turnaroundMinutes);
  const moved: string[] = [];
  for (const block of blocks) {
    const { busyUntil } = busyWindow(block.startsAt, block.endsAt, boat.turnaroundMinutes);
    if (busyUntil.getTime() === block.busyUntil.getTime()) continue;
    const attempt = await trySavepoint(ctx, (sp) => setBlockBusyUntil(sp.tx, block.id, busyUntil));
    if (!attempt.ok) {
      if (!(attempt.error instanceof SlotTakenError)) throw attempt.error;
      const conflicts = (
        await findBusyConflicts(
          ctx.tx,
          [{ boatId: boat.boatId, startsAt: block.startsAt, busyUntil }],
          [],
          ctx.now
        )
      ).filter(
        (c) => !(c.kind === block.kind && c.startsAt.getTime() === block.startsAt.getTime())
      );
      throw new SlotTakenError(
        conflicts,
        `With that turnaround, the ${BLOCK_LABELS[block.kind]} block on ${boat.name} (${formatLocalRange(block.startsAt, block.endsAt, boat.timezone)}) runs into the next booking. Move the block or shorten the turnaround.`
      );
    }
    moved.push(block.id);
  }
  return { blockIds: moved };
};

/**
 * The boat form's booking settings save: updateBoatBookingSettings, then,
 * when the turnaround was part of the change, the blocks re-padded to it in
 * the same transaction. One event: the settings change (its turnaround
 * covers the blocks too).
 */
export const updateBoatBookingSettingsWithBlocks: UseCase<
  { boatId: string; patch: BoatBookingPatch },
  void
> = async (ctx, input) => {
  await updateBoatBookingSettings(ctx, input);
  if (input.patch.turnaroundMinutes !== undefined) {
    await repadBoatBlocks(ctx, { boatId: input.boatId });
  }
};
