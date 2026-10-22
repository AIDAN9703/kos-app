import { busyWindow } from "@/features/availability/domain/busy-window";
import { logEvent } from "@/features/history/log";
import { actorFields } from "@/shared/lib/auth/actor";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { BLOCK_KINDS, type BlockKind } from "@/shared/domain/values";
import { AccessDenied, InvalidFields, RuleError, type RuleViolation } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getBoatCalendarFacts } from "../queries/busy-time.reads";
import { insertBlock } from "../queries/busy-time.writes";
import {
  assertMayBlock,
  BLOCK_LABELS,
  claimSlot,
  clearExpiredHolds,
  formatLocalRange,
} from "./busy-steps";

/**
 * STAFF with boat:block, or the OWNER of that boat. Padded with the boat's turnaround like every
 * row.
 *
 * Expired holds on the boat are cleared first. A block over a trip, a live
 * hold or another block is refused with SlotTakenError, listing what's there.
 * Logged as boat.blocked on the boat and its owner account.
 */
export const addBlock: UseCase<
  { boatId: string; kind: BlockKind; startsAt: Date; endsAt: Date; note?: string | null },
  { blockId: string }
> = async (ctx, input) => {
  const boat = await getBoatCalendarFacts(ctx.tx, input.boatId);
  if (!boat) throw new AccessDenied("That boat isn't there.", 404);
  assertMayBlock(ctx.actor, boat.ownerAccountId);
  if (!(BLOCK_KINDS as readonly string[]).includes(input.kind)) {
    throw new InvalidFields({ kind: ["Pick what the block is for."] });
  }
  const violations: RuleViolation[] = [];
  if (!(input.endsAt.getTime() > input.startsAt.getTime())) {
    violations.push({
      code: "BAD_RANGE",
      message: "A block has to end after it starts.",
      hard: true,
    });
  } else if (input.endsAt.getTime() <= ctx.now.getTime()) {
    violations.push({ code: "IN_PAST", message: "That time has already passed.", hard: true });
  }
  if (violations.length > 0) throw new RuleError(violations);

  await clearExpiredHolds(ctx, [boat.boatId], null);
  const window = busyWindow(input.startsAt, input.endsAt, boat.turnaroundMinutes);
  const note = input.note?.trim() || null;
  const blockId = await claimSlot(
    ctx,
    { boatId: boat.boatId, startsAt: window.startsAt, busyUntil: window.busyUntil },
    [],
    (tx) =>
      insertBlock(tx, {
        boatId: boat.boatId,
        kind: input.kind,
        startsAt: window.startsAt,
        endsAt: window.endsAt,
        busyUntil: window.busyUntil,
        note,
        userId: actorFields(ctx.actor).actorUserId,
      }),
    `${boat.name} is already busy at that time.`
  );

  await logEvent(ctx, {
    boatId: boat.boatId,
    ownerAccountId: boat.ownerAccountId,
    type: EVENT_TYPES.BOAT_BLOCKED,
    summary: `${boat.name} blocked (${BLOCK_LABELS[input.kind]}): ${formatLocalRange(window.startsAt, window.endsAt, boat.timezone)}`,
    content: note,
    data: {
      blockId,
      kind: input.kind,
      startsAt: window.startsAt.toISOString(),
      endsAt: window.endsAt.toISOString(),
      busyUntil: window.busyUntil.toISOString(),
    },
  });
  return { blockId };
};
