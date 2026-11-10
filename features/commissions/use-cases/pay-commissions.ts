import { logEvent } from "@/features/history/log";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { localDate, type LocalDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { TripStage } from "@/shared/domain/values";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { commissionBases, commissionDue, tripEconomics, type Cents } from "@/shared/money";
import { paidSummary, paidViaFor, payProblems, totalOf } from "../domain/pay";
import { getBroker } from "../queries/brokers.reads";
import { getCommissionOwners } from "../queries/commissions.reads";
import { lockCommissions, markCommissionPaid } from "../queries/commissions.writes";

export interface PayCommissionsInput {
  brokerId: string;
  commissionIds: string[];
  /** The local day it was sent (Zelle) or paid through payroll. */
  paidOn: LocalDate;
  reference: string | null;
}

/**
 * Mark paid (PORTALS 9.9, 10.1 row 35): one broker's locked commissions,
 * payable by `paidOn`, paid at what each comes to now (commissionDue: the
 * locked amount, or a Cancelled trip's share of what was kept). Outside
 * brokers are paid by Zelle, team brokers through payroll; that's the
 * broker's, not the caller's, to say. One commission.paid event per trip.
 * Needs commission:manage. Locks the trips first, in id order, then the rows.
 */
export const payCommissions: UseCase<PayCommissionsInput, { paidCents: Cents; count: number }> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { commission: ["manage"] });
  // Not a day still to come in the team's zone: a later day would pass commissions not payable yet.
  if (input.paidOn > localDate(ctx.now, DEFAULT_TIMEZONE)) {
    throw new RuleError([{ code: "PAID_ON", message: "That day hasn't happened yet.", hard: true }]);
  }
  const broker = await getBroker(ctx.tx, input.brokerId);
  if (!broker) throw new AccessDenied("That broker doesn't exist.", 404);
  const ids = [...new Set(input.commissionIds)];
  const owners = await getCommissionOwners(ctx.tx, ids);
  if (owners.length !== ids.length || owners.some((o) => o.brokerId !== broker.id)) {
    throw new RuleError([{ code: "NOT_THEIRS", message: `Those aren't all ${broker.name}'s commissions.`, hard: true }]);
  }

  const tripIds = [...new Set(owners.map((o) => o.tripId))].sort();
  const trips = new Map<string, { number: number; stage: TripStage }>();
  for (const id of tripIds) {
    const t = await lockTrip(ctx.tx, id);
    trips.set(id, { number: t.number, stage: t.stage });
  }
  const rows = await lockCommissions(ctx.tx, ids);
  const facts = await loadTripMoneyFacts(ctx.tx, tripIds);

  const candidates = rows.map((r) => {
    const trip = trips.get(r.tripId)!;
    const f = facts.get(r.tripId);
    const bases = f
      ? commissionBases(tripEconomics({ ...f, commissions: [] }))
      : { kosKeepsCents: 0, tripPriceCents: 0 };
    return {
      row: r,
      tripRef: formatTripRef(trip.number),
      due: commissionDue(r, { stage: trip.stage, ...bases }),
      payableOn: r.payableOn,
    };
  });
  const problems = payProblems(candidates, input.paidOn);
  if (problems.length > 0) {
    throw new RuleError(problems.map((message) => ({ code: "NOT_PAYABLE", message, hard: true })));
  }

  const via = paidViaFor(broker.isTeam);
  // Kept as midday UTC, so it reads as that day across US time zones (as owner payouts do).
  const paidAt = new Date(`${input.paidOn}T12:00:00Z`);
  for (const c of candidates) {
    await markCommissionPaid(ctx.tx, c.row.id, {
      amountCents: c.due.amountCents,
      paidAt,
      paidVia: via,
      reference: input.reference,
      lockedAt: c.row.lockedAt ?? ctx.now,
    });
  }
  for (const tripId of tripIds) {
    const mine = candidates.filter((c) => c.row.tripId === tripId);
    await logEvent(ctx, {
      tripId,
      type: EVENT_TYPES.COMMISSION_PAID,
      summary: paidSummary(broker.name, totalOf(mine), via),
      after: { status: "PAID", paidOn: input.paidOn, paidVia: via, reference: input.reference },
      data: { brokerId: broker.id, commissionIds: mine.map((c) => c.row.id) },
    });
  }
  return { paidCents: totalOf(candidates), count: candidates.length };
};
