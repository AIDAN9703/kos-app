import type { UseCase } from "@/shared/lib/use-case";
import { deleteExpiredHolds, deletePastBusy } from "../queries/busy-time.writes";
import { logHoldsExpired } from "./expired-holds";

/**
 * Job sweep-holds: deletes expired holds (logging trip.hold_expired) and rows whose busy_until has
 * passed.
 *
 * It never waits: rows (and trips) another transaction has locked are left
 * for that transaction or the next sweep, 15 minutes on. Safe to repeat.
 */
export const sweepExpiredHolds: UseCase<
  Record<string, never>,
  { expired: number; past: number }
> = async (ctx) => {
  const expired = await deleteExpiredHolds(ctx.tx, ctx.now);
  await logHoldsExpired(ctx, expired);
  const past = await deletePastBusy(ctx.tx, ctx.now);
  return { expired: expired.length, past };
};
