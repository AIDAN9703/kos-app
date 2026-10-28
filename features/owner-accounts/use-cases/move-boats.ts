import { logEvent } from "@/features/history/log";
import { boatOwners, tripBoatsToMove } from "@/features/owner-payouts/queries/boat-owners.reads";
import {
  approvalToSave,
  instantBookApprovalError,
  OWNER_APPROVAL_REQUIRED,
} from "@/features/boats/domain/owner-approval";
import { setBoatsApproval, setBoatsOwner } from "@/features/owner-payouts/queries/boat-owners.writes";
import { getPayoutAccount } from "@/features/owner-payouts/queries/payouts.reads";
import { reclaimFromPreviousOwnersFlow } from "@/features/owner-payouts/use-cases/reclaim-from-previous-owners.flow";
import { lockTripBoat, updateTripBoat } from "@/features/trips/queries/trip-boats.writes";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { OPEN_STAGES, type OwnerApproval, type TripStage } from "@/shared/domain/values";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";

type MoveInput = {
  boatIds: string[];
  toOwnerAccountId: string;
  /**
   * Ask or Pre-approved for the moved boats (PORTALS 7.1), required unless
   * they move to KOS fleet, which is always pre-approved.
   */
  ownerApproval?: OwnerApproval;
};
type MoveOutput = { movedTripBoatIds: string[] };

/**
 * Moves boats, and some of their trip boats, to another owner (rule 11.8).
 * A trip boat keeps the owner it had at the time, so who is paid for it moves
 * only with it. Lock order: the trips, then their trip boats, in id order.
 * After commit, money the old owners still hold for the moved trip boats is
 * pulled back, so the new owner is paid instead.
 */
async function moveBoats(
  ctx: Ctx,
  input: MoveInput,
  mode: "sale" | "correction"
): Promise<MoveOutput> {
  requireActorCan(ctx.actor, { owner: ["edit"] });
  const boatIds = [...new Set(input.boatIds)].sort();
  if (boatIds.length === 0) return { movedTripBoatIds: [] };
  const target = await getPayoutAccount(ctx.tx, input.toOwnerAccountId);
  if (!target) throw new AccessDenied("Owner not found", 404);
  const before = await boatOwners(ctx.tx, boatIds);
  if (before.length !== boatIds.length) throw new AccessDenied("A boat isn't there any more.", 404);
  if (!target.isHouse && input.ownerApproval === undefined) {
    throw new InvalidFields({ ownerApproval: [OWNER_APPROVAL_REQUIRED] });
  }
  const ownerApproval = approvalToSave(target.isHouse, input.ownerApproval ?? "PRE_APPROVED");
  for (const b of before) {
    const clash = instantBookApprovalError({ instantBook: b.instantBook, ownerApproval });
    if (clash) throw new InvalidFields({ ownerApproval: [`${b.name}: ${clash}`] });
  }

  const toMove = await tripBoatsToMove(ctx.tx, {
    boatIds,
    toOwnerAccountId: target.id,
    upcomingAfter: mode === "sale" ? ctx.now : null,
  });
  const stages = new Map<string, TripStage>();
  for (const tripId of [...new Set(toMove.map((tb) => tb.tripId))].sort()) {
    stages.set(tripId, (await lockTrip(ctx.tx, tripId)).stage);
  }
  const moved: {
    tripBoatId: string;
    tripId: string;
    boatId: string;
    fromOwnerAccountId: string;
  }[] = [];
  for (const tb of [...toMove].sort((a, b) => (a.tripBoatId < b.tripBoatId ? -1 : 1))) {
    // Read again under the lock: a swap, a cancellation or a date change may
    // have landed between the read above and the trip lock.
    const locked = await lockTripBoat(ctx.tx, tb.tripBoatId);
    if (locked.ownerAccountId === target.id || !boatIds.includes(locked.boatId)) continue;
    if (mode === "sale") {
      const stage = stages.get(locked.tripId);
      const upcomingOpen =
        locked.removedAt === null &&
        locked.startsAt.getTime() > ctx.now.getTime() &&
        stage !== undefined &&
        OPEN_STAGES.includes(stage);
      if (!upcomingOpen) continue;
    }
    await updateTripBoat(ctx.tx, locked.id, { ownerAccountId: target.id, updatedAt: ctx.now });
    moved.push({
      tripBoatId: locked.id,
      tripId: locked.tripId,
      boatId: locked.boatId,
      fromOwnerAccountId: locked.ownerAccountId,
    });
  }
  const movedBoatIds = before.filter((b) => b.ownerAccountId !== target.id).map((b) => b.boatId);
  await setBoatsOwner(ctx.tx, movedBoatIds, target.id);
  await setBoatsApproval(ctx.tx, movedBoatIds, ownerApproval);

  const names = new Map<string, string>([[target.id, target.name]]);
  for (const id of new Set([
    ...before.map((b) => b.ownerAccountId),
    ...moved.map((m) => m.fromOwnerAccountId),
  ])) {
    if (!names.has(id))
      names.set(id, (await getPayoutAccount(ctx.tx, id))?.name ?? "another owner");
  }
  const why = mode === "sale" ? "the boat changed owner" : "it was filed under the wrong owner";
  for (const b of before) {
    const tripBoatIds = moved.filter((m) => m.boatId === b.boatId).map((m) => m.tripBoatId);
    if (b.ownerAccountId === target.id && tripBoatIds.length === 0) continue;
    await logEvent(ctx, {
      boatId: b.boatId,
      ownerAccountId: target.id,
      type: EVENT_TYPES.BOAT_OWNER_MOVED,
      summary: `${b.name} moved from ${names.get(b.ownerAccountId)} to ${target.name} (${why}), with ${tripBoatIds.length} ${tripBoatIds.length === 1 ? "trip" : "trips"}`,
      before: { ownerAccountId: b.ownerAccountId },
      after: { ownerAccountId: target.id },
      data: { mode, tripBoatIds },
    });
  }
  for (const m of moved) {
    await logEvent(ctx, {
      tripId: m.tripId,
      tripBoatId: m.tripBoatId,
      boatId: m.boatId,
      ownerAccountId: target.id,
      type: EVENT_TYPES.BOAT_OWNER_MOVED,
      summary: `Owner changed from ${names.get(m.fromOwnerAccountId)} to ${target.name} (${why})`,
      before: { ownerAccountId: m.fromOwnerAccountId },
      after: { ownerAccountId: target.id },
      data: { mode },
    });
  }

  const movedTripBoatIds = moved.map((m) => m.tripBoatId);
  if (movedTripBoatIds.length > 0) ctx.after(() => reclaimFromPreviousOwnersFlow(movedTripBoatIds));
  return { movedTripBoatIds };
}

/**
 * A sale: the boats' upcoming trip boats on open trips move to the new owner;
 * past trips stay with the old one. Needs owner:edit. After commit, money the
 * old owner holds for the moved ones is reclaimed.
 */
export const changeBoatOwner: UseCase<MoveInput, MoveOutput> = (ctx, input) =>
  moveBoats(ctx, input, "sale");

/**
 * A correction: the boats were filed under the wrong owner, so every one of
 * their trip boats moves. Needs owner:edit. After commit, the same reclaim.
 */
export const correctBoatOwner: UseCase<MoveInput, MoveOutput> = (ctx, input) =>
  moveBoats(ctx, input, "correction");
