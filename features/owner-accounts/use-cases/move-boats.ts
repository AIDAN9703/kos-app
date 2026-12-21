import { logEvent } from "@/features/history/log";
import { boatOwners, tripBoatsToMove } from "@/features/owner-payouts/queries/boat-owners.reads";
import { setBoatsOwner } from "@/features/owner-payouts/queries/boat-owners.writes";
import { NO_RELEASE } from "@/features/owner-payouts/domain/release";
import { getPayoutAccount } from "@/features/owner-payouts/queries/payouts.reads";
import { reclaimFromPreviousOwnersFlow } from "@/features/owner-payouts/use-cases/reclaim-from-previous-owners.flow";
import { lockTripBoat, updateTripBoat } from "@/features/trips/queries/trip-boats.writes";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { OPEN_STAGES, type TripStage } from "@/shared/domain/values";
import { requireActorCan, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { MOVE_OWNER_PAY } from "../domain/staff-access";

type MoveInput = { boatIds: string[]; toOwnerAccountId: string };
type MoveOutput = { movedTripBoatIds: string[] };
export type MoveMode = "sale" | "correction";

/** What a role without owner:move-boats is told, by why the boat moves. */
const MOVE_REFUSED: Record<MoveMode, string> = {
  sale: "Only an admin can move a boat to another owner: who is asked and paid for its trips moves with it.",
  correction:
    "Only an admin can move a boat filed under the wrong owner: its past trips and their pay move too.",
};

/**
 * Moving a boat to another owner moves who is asked and paid for its trips,
 * so it needs owner:edit and owner:move-boats (admins and super admins),
 * whichever trips it carries (BUSINESS-RULES 13.10: Operations don't move
 * boats between owners). Set owner checks it before it makes a new owner.
 */
export function requireMayMoveBoats(actor: Actor, mode: MoveMode): void {
  requireActorCan(actor, { owner: ["edit"] });
  requireActorCan(actor, MOVE_OWNER_PAY, MOVE_REFUSED[mode]);
}

/**
 * Moves boats, and some of their trip boats, to another owner (rule 11.8).
 * A trip boat keeps the owner it had at the time, so who is paid for it moves
 * only with it. Lock order: the trips, then their trip boats, in id order.
 * After commit, money the old owners still hold for the moved trip boats is
 * pulled back, so the new owner is paid instead. Needs owner:move-boats
 * (requireMayMoveBoats).
 */
async function moveBoats(ctx: Ctx, input: MoveInput, mode: MoveMode): Promise<MoveOutput> {
  requireMayMoveBoats(ctx.actor, mode);
  const boatIds = [...new Set(input.boatIds)].sort();
  if (boatIds.length === 0) return { movedTripBoatIds: [] };
  const target = await getPayoutAccount(ctx.tx, input.toOwnerAccountId);
  if (!target) throw new AccessDenied("Owner not found", 404);
  const before = await boatOwners(ctx.tx, boatIds);
  if (before.length !== boatIds.length) throw new AccessDenied("A boat isn't there any more.", 404);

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
    await updateTripBoat(ctx.tx, locked.id, {
      ownerAccountId: target.id,
      ...NO_RELEASE,
      updatedAt: ctx.now,
    });
    moved.push({
      tripBoatId: locked.id,
      tripId: locked.tripId,
      boatId: locked.boatId,
      fromOwnerAccountId: locked.ownerAccountId,
    });
  }
  const movedBoatIds = before.filter((b) => b.ownerAccountId !== target.id).map((b) => b.boatId);
  await setBoatsOwner(ctx.tx, movedBoatIds, target.id);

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
 * past trips stay with the old one. Needs owner:edit and owner:move-boats.
 * After commit, money the old owner holds for the moved ones is reclaimed.
 */
export const changeBoatOwner: UseCase<MoveInput, MoveOutput> = (ctx, input) =>
  moveBoats(ctx, input, "sale");

/**
 * A correction: the boats were filed under the wrong owner, so every one of
 * their trip boats moves. Needs owner:edit and owner:move-boats. After commit,
 * the same reclaim.
 */
export const correctBoatOwner: UseCase<MoveInput, MoveOutput> = (ctx, input) =>
  moveBoats(ctx, input, "correction");
