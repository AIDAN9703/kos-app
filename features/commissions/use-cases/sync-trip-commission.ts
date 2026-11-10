import { logEvent } from "@/features/history/log";
import { loadOneTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { getTripTimezone } from "@/features/trips/queries/trips.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields } from "@/shared/lib/auth/actor";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { commissionBases, formatCents, rateWords, tripEconomics } from "@/shared/money";
import { commissionSteps, type SyncStep } from "../domain/commission-sync";
import { dayWords } from "../domain/commission-words";
import { getBrokerNames, getCommissionTrip } from "../queries/commissions.reads";
import {
  insertCommission,
  lockTripCommissions,
  updateCommission,
} from "../queries/commissions.writes";

/**
 * Keeps the trip's BROUGHT commission in step with it (commissionSteps):
 * written with the broker's rate frozen when the trip is booked, locked when
 * it's Completed or Cancelled, cancelled when it's Lost or assigned to
 * someone else. The broker is whoever the trip is assigned to, when they're
 * a broker (getCommissionTrip): the team, admins included, never earns.
 * Called inside the trip's transaction, with the trip locked, by every stage
 * move (moveStage) and every change of assignee. Not a door's: it asks for no
 * permission of its own, since the caller has.
 */
export const syncTripCommission: UseCase<{ tripId: string }, void> = async (ctx, input) => {
  const trip = await getCommissionTrip(ctx.tx, input.tripId);
  if (!trip) return;
  const rows = await lockTripCommissions(ctx.tx, input.tripId);
  // Most trips: no broker and nothing owed.
  if (!trip.broker && !rows.some((r) => r.status === "OWED")) return;

  const facts = await loadOneTripMoneyFacts(ctx.tx, input.tripId);
  if (!facts) return;
  const timezone = (await getTripTimezone(ctx.tx, input.tripId)) ?? DEFAULT_TIMEZONE;
  const steps = commissionSteps({
    stage: trip.stage,
    broker: trip.broker && { brokerId: trip.broker.brokerId, rateBps: trip.broker.rateBps },
    rows,
    bases: commissionBases(tripEconomics({ ...facts, commissions: [] })),
    boats: facts.boats,
    timezone,
    now: ctx.now,
  });
  if (steps.length === 0) return;

  const names = await getBrokerNames(ctx.tx, steps.map((s) => s.brokerId));
  for (const step of steps) {
    await apply(ctx, input.tripId, step, names.get(step.brokerId) ?? "the broker");
  }
};

const CANCELLED_WHY = {
  BROKER_CHANGED: "the trip was reassigned",
  LOST: "the trip was lost",
  NOT_BOOKED: "the trip isn't booked",
} as const;

async function apply(ctx: Ctx, tripId: string, step: SyncStep, name: string): Promise<void> {
  if (step.kind === "CANCEL") {
    await updateCommission(ctx.tx, step.id, { status: "CANCELLED", note: `Cancelled: ${CANCELLED_WHY[step.why]}` });
    await logEvent(ctx, {
      tripId,
      type: EVENT_TYPES.COMMISSION_COMPUTED,
      summary: `${name}'s commission cancelled: ${CANCELLED_WHY[step.why]}`,
      after: { status: "CANCELLED" },
      data: { commissionId: step.id, brokerId: step.brokerId, why: step.why },
    });
    return;
  }

  const w = step.write;
  const rate = w.rateBps === null ? "a fixed amount" : rateWords(w.rateBps, w.basis);
  const locked = w.lockedAt && w.payableOn
    ? `locked at ${formatCents(w.amountCents)}, payable ${dayWords(w.payableOn)}`
    : null;
  let id: string;
  let summary: string | null;
  if (step.kind === "CREATE") {
    ({ id } = await insertCommission(ctx.tx, {
      tripId,
      brokerId: step.brokerId,
      ...w,
      createdByUserId: actorFields(ctx.actor).actorUserId,
    }));
    summary = `Commission for ${name}: ${rate}${locked ? `, ${locked}` : ""}`;
  } else {
    id = step.id;
    await updateCommission(ctx.tx, step.id, { ...w, ...(step.change === "REVIVED" ? { status: "OWED" as const, note: null } : {}) });
    summary =
      step.change === "REVIVED"
        ? `Commission for ${name} back on: ${rate}${locked ? `, ${locked}` : ""}`
        : step.change === "LOCKED"
          ? `${name}'s commission ${locked}`
          : step.change === "UNLOCKED"
            ? `${name}'s commission is an estimate again: the trip reopened`
            : null;
  }
  if (summary === null) return; // the estimate moved with the price: not history
  await logEvent(ctx, {
    tripId,
    type: EVENT_TYPES.COMMISSION_COMPUTED,
    summary,
    after: {
      rateBps: w.rateBps,
      basis: w.basis,
      amountCents: w.amountCents,
      lockedAt: w.lockedAt,
      payableOn: w.payableOn,
    },
    data: { commissionId: id, brokerId: step.brokerId },
  });
}
