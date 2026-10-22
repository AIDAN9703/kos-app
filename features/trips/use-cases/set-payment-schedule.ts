import { EVENT_TYPES } from "@/shared/domain/event-types";
import { addDays, type LocalDate } from "@/shared/domain/local-time";
import { RuleError, type RuleViolation } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import { retryReserve } from "./retry-reserve";
import { assertOpenTrip, cancelCheckouts, moneyNow, requireStaff, tripEvent } from "./trip-helpers";

/** A real calendar date, "YYYY-MM-DD". */
function isLocalDate(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  try {
    return addDays(d, 0) === d;
  } catch {
    return false;
  }
}

/**
 * Needs trip:set-schedule. The deposit share and a due date override.
 *
 * Open trips only. The amounts on offer change with it, so open checkouts are
 * cancelled; and a Requested or Quoted trip that's now paid enough (a smaller
 * deposit) reserves. A due-date override of null goes back to the trip's
 * balance_due_days before the first start.
 */
export const setPaymentSchedule: UseCase<
  { tripId: string; depositBps?: number; balanceDueOn?: LocalDate | null },
  void
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["set-schedule"] });
  const v: RuleViolation[] = [];
  if (
    input.depositBps !== undefined &&
    (!Number.isSafeInteger(input.depositBps) || input.depositBps < 0 || input.depositBps > 10_000)
  ) {
    v.push({ code: "DEPOSIT", message: "The deposit is 0% to 100%.", hard: true });
  }
  if (
    input.balanceDueOn !== undefined &&
    input.balanceDueOn !== null &&
    !isLocalDate(input.balanceDueOn)
  ) {
    v.push({ code: "DUE_DATE", message: "The due date isn't a date.", hard: true });
  }
  if (v.length > 0) throw new RuleError(v);

  const trip = await lockTrip(ctx.tx, input.tripId);
  assertOpenTrip(trip);
  const patch = {
    ...(input.depositBps !== undefined && input.depositBps !== trip.depositBps
      ? { depositBps: input.depositBps }
      : {}),
    ...(input.balanceDueOn !== undefined && input.balanceDueOn !== trip.balanceDueOn
      ? { balanceDueOn: input.balanceDueOn }
      : {}),
  };
  if (Object.keys(patch).length === 0) return;
  const before = await moneyNow(ctx, trip.id);
  await updateTrip(ctx.tx, trip.id, patch);
  const after = await moneyNow(ctx, trip.id);
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.SCHEDULE_CHANGED,
    summary: "Payment schedule changed",
    before: {
      depositBps: trip.depositBps,
      balanceDueOn: trip.balanceDueOn,
      depositCents: before.money.depositCents,
      dueDate: before.money.dueDate,
    },
    after: {
      depositBps: patch.depositBps ?? trip.depositBps,
      balanceDueOn: "balanceDueOn" in patch ? patch.balanceDueOn : trip.balanceDueOn,
      depositCents: after.money.depositCents,
      dueDate: after.money.dueDate,
    },
  });
  await cancelCheckouts(ctx, trip);
  await retryReserve(ctx, trip.id);
};
