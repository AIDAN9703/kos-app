import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { BlockKind } from "@/shared/domain/values";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getBlock } from "../queries/busy-time.reads";
import { deleteBlock } from "../queries/busy-time.writes";
import { assertMayBlock, BLOCK_LABELS, formatLocalRange } from "./busy-steps";

/**
 * Removes a block. Only blocks: a trip's row is never removed here. Logged as
 * boat.unblocked.
 *
 * Staff with boat:block may remove any block on the boat. The boat's owner
 * account (owners and managers) may remove only the blocks its own people
 * made: one staff set, say for repairs, keeps the boat off sale until staff
 * lift it.
 */
export const removeBlock: UseCase<{ blockId: string }, void> = async (ctx, input) => {
  const block = await getBlock(ctx.tx, input.blockId);
  if (!block) throw new AccessDenied("That block isn't there.", 404);
  assertMayBlock(ctx.actor, block.ownerAccountId);
  if (
    ctx.actor.kind === "OWNER" &&
    !block.createdByOwnerSide &&
    block.createdByUserId !== ctx.actor.userId
  ) {
    throw new AccessDenied("Only the KOS team can remove this block. Ask the team to lift it.");
  }
  const removed = await deleteBlock(ctx.tx, block.id);
  if (!removed) throw new AccessDenied("That block isn't there.", 404);

  const kind = removed.kind as BlockKind;
  await logEvent(ctx, {
    boatId: removed.boatId,
    ownerAccountId: block.ownerAccountId,
    type: EVENT_TYPES.BOAT_UNBLOCKED,
    summary: `${block.boatName} unblocked (${BLOCK_LABELS[kind]}): ${formatLocalRange(removed.startsAt, removed.endsAt, block.timezone)}`,
    content: removed.note,
    data: {
      blockId: removed.id,
      kind,
      startsAt: removed.startsAt.toISOString(),
      endsAt: removed.endsAt.toISOString(),
    },
  });
};
