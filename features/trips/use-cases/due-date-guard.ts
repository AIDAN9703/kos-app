import type { LocalDate } from "@/shared/domain/local-time";
import { actorCan } from "@/shared/lib/auth/actor";
import { RuleError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { movedTripRefusals } from "../domain/schedule-limits";
import { loadOneTripMoneyFacts } from "../queries/trip-money.reads";
import type { TripRow } from "../trip.types";

/**
 * A trip's due-date override against its first day, when its boats move
 * (updateTripDetails) or one is added (addTripBoat): without trip:pay-later
 * (Operations, and a broker changing their own trip before it's booked,
 * trip:draft) the override can't end up after the new first day, whoever set
 * it (movedTripRefusals), so a due date set to the first day can't become a
 * quiet pay later by moving the trip earlier. Operations are told to move the
 * due date first; a broker, who can't (no trip:set-schedule), to ask the KOS
 * team. A Change boat (swapTripBoat) keeps the times and the region, so its
 * first day never moves.
 */

/** What the trip was like before the change, when there's anything to check. */
export interface DueDateGuard {
  tripId: string;
  dueOn: LocalDate;
  firstDayBefore: LocalDate | null;
  /** trip:set-schedule: may change the due date themselves (picks the refusal's words). */
  maySetSchedule: boolean;
}

/**
 * Read before the change: null when nothing can go wrong (pay later is the
 * actor's, or the trip has no override). A trip on pay later is held to it
 * too: its due date makes nothing overdue now, but pay later ends when the
 * trip is lost, and a late date would then stand as an admin's on a reopen.
 */
export async function dueDateGuard(
  ctx: Ctx,
  trip: Pick<TripRow, "id" | "balanceDueOn">
): Promise<DueDateGuard | null> {
  if (trip.balanceDueOn === null || actorCan(ctx.actor, { trip: ["pay-later"] })) return null;
  const facts = await loadOneTripMoneyFacts(ctx.tx, trip.id);
  if (!facts) return null;
  return {
    tripId: trip.id,
    dueOn: trip.balanceDueOn,
    firstDayBefore: facts.schedule.firstStartLocalDate,
    maySetSchedule: actorCan(ctx.actor, { trip: ["set-schedule"] }),
  };
}

/**
 * After the change is written, in the same transaction: a refusal throws,
 * which undoes it all (nothing after COMMIT runs).
 */
export async function assertDueNotAfterTrip(ctx: Ctx, guard: DueDateGuard | null): Promise<void> {
  if (!guard) return;
  const facts = await loadOneTripMoneyFacts(ctx.tx, guard.tripId);
  const refused = movedTripRefusals({
    mayPayLater: false,
    maySetSchedule: guard.maySetSchedule,
    dueOn: guard.dueOn,
    firstDayBefore: guard.firstDayBefore,
    firstDayAfter: facts?.schedule.firstStartLocalDate ?? null,
  });
  if (refused.length > 0) throw new RuleError(refused);
}
