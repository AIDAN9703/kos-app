import { formatInTimeZone } from "date-fns-tz";
import { requireActorCan, type Actor } from "@/shared/lib/auth/actor";
import type { BlockKind } from "@/shared/domain/values";
import { awayZone } from "@/shared/domain/zone";
import { AccessDenied, SlotTakenError } from "@/shared/lib/errors";
import { trySavepoint, type Ctx } from "@/shared/lib/use-case";
import { findBusyConflicts } from "../queries/busy-time.reads";
import { deleteExpiredHolds, type ExpiredHold } from "../queries/busy-time.writes";
import { logHoldsExpired } from "./expired-holds";
import { logExpiredHoldsFlow } from "./log-expired-holds.flow";

/**
 * Steps the availability use cases share. Not use cases themselves: each runs
 * inside the caller's ctx.
 */

/**
 * Deletes expired holds on these boats inside the transaction that books.
 * The constraint has no WHERE clause, so an expired hold would still block
 * (SCHEMA §4). The booking trip's own are logged now. Other trips' are logged
 * after commit, in their own transaction: logging them here would share-lock
 * their trip rows, which could wait on a transaction that's waiting on us.
 */
export async function clearExpiredHolds(
  ctx: Ctx,
  boatIds: string[],
  ownTripId: string | null
): Promise<ExpiredHold[]> {
  const cleared = await deleteExpiredHolds(ctx.tx, ctx.now, boatIds);
  const own = cleared.filter((h) => h.tripId === ownTripId);
  const others = cleared.filter((h) => h.tripId !== ownTripId);
  if (own.length > 0) await logHoldsExpired(ctx, own);
  if (others.length > 0) {
    const clearedAt = ctx.now;
    ctx.after(() => logExpiredHoldsFlow(others, clearedAt));
  }
  return cleared;
}

/**
 * Runs one busy_time write in a savepoint. When the exclusion constraint
 * refuses it, the savepoint is rolled back, the rows it clashed with are read
 * back on the still-healthy transaction, and SlotTakenError carries them
 * (ARCHITECTURE 5.2, step 4). Any other error is rethrown as it was.
 */
export async function claimSlot<T>(
  ctx: Ctx,
  window: { boatId: string; startsAt: Date; busyUntil: Date },
  exceptTripBoatIds: string[],
  write: (tx: Ctx["tx"]) => Promise<T>,
  message?: string
): Promise<T> {
  const attempt = await trySavepoint(ctx, (sp) => write(sp.tx));
  if (attempt.ok) return attempt.value;
  if (!(attempt.error instanceof SlotTakenError)) throw attempt.error;
  const conflicts = await findBusyConflicts(ctx.tx, [window], exceptTripBoatIds, ctx.now);
  throw new SlotTakenError(conflicts, message ?? attempt.error.message);
}

/**
 * Who may block a boat's dates: staff with boat:block, or the boat's owner
 * account (its owners and managers alike). Cron and the system may too.
 */
export function assertMayBlock(actor: Actor, boatOwnerAccountId: string): void {
  if (actor.kind === "OWNER") {
    if (actor.ownerAccountId !== boatOwnerAccountId) throw new AccessDenied();
    return;
  }
  requireActorCan(actor, { boat: ["block"] });
}

/**
 * Who may connect, pause or remove a boat's imported calendars: staff with
 * boat:edit, or the boat's owner account (owners and managers, PORTALS 4.2).
 */
export function assertMayManageCalendars(actor: Actor, boatOwnerAccountId: string): void {
  if (actor.kind === "OWNER") {
    if (actor.ownerAccountId !== boatOwnerAccountId) throw new AccessDenied("That calendar isn't there.", 404);
    return;
  }
  requireActorCan(actor, { boat: ["edit"] });
}

export const BLOCK_LABELS: Record<BlockKind, string> = {
  OWNER_USE: "owner use",
  MAINTENANCE: "maintenance",
  WEATHER: "weather",
  BLOCK: "blocked",
};

/** "Jul 10, 2026 2:00 PM – Jul 10, 2026 6:00 PM" on the boat's clock, with its zone when it isn't the team's. */
export function formatLocalRange(startsAt: Date, endsAt: Date, timezone: string): string {
  const fmt = (d: Date) => formatInTimeZone(d, timezone, "MMM d, yyyy h:mm a");
  const zone = awayZone(startsAt, timezone) ?? awayZone(endsAt, timezone);
  return `${fmt(startsAt)} – ${fmt(endsAt)}${zone ? ` ${zone}` : ""}`;
}
