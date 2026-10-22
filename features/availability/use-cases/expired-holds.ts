import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Ctx } from "@/shared/lib/use-case";
import type { ExpiredHold } from "../queries/busy-time.writes";

/**
 * One trip.hold_expired event per trip for holds that were deleted because
 * they ran out. Returns how many trips it logged.
 */
export async function logHoldsExpired(ctx: Ctx, holds: readonly ExpiredHold[]): Promise<number> {
  const byTrip = new Map<string, ExpiredHold[]>();
  for (const hold of holds) byTrip.set(hold.tripId, [...(byTrip.get(hold.tripId) ?? []), hold]);
  // Trip id order, one statement at a time (never Promise.all on one tx).
  for (const tripId of [...byTrip.keys()].sort()) {
    const list = byTrip.get(tripId) ?? [];
    const checkout = list.some((h) => h.kind === "CHECKOUT_HOLD");
    await logEvent(ctx, {
      tripId,
      type: EVENT_TYPES.HOLD_EXPIRED,
      summary: checkout
        ? "The checkout hold on the dates ran out."
        : "The quote hold on the dates ran out.",
      data: {
        tripBoatIds: list.map((h) => h.tripBoatId),
        boatIds: list.map((h) => h.boatId),
        kinds: list.map((h) => h.kind),
        expiresAt: list.map((h) => h.expiresAt?.toISOString() ?? null),
      },
    });
  }
  return byTrip.size;
}
