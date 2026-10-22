import { EVENT_TYPES } from "@/shared/domain/event-types";
import { TRIP_COST_KINDS } from "@/shared/domain/values";
import { RuleError, type RuleViolation } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTripBoats, updateTripBoat } from "../queries/trip-boats.writes";
import { replaceCosts } from "../queries/trip-lines.writes";
import { lockTrip } from "../queries/trips.writes";
import { actorUserId, assertVisible, requireStaff, tripEvent } from "./trip-helpers";

const wholeCents = (n: number) => Number.isSafeInteger(n) && n >= 0;

/**
 * The trip's costs (fuel, dockage, crew, other) and each boat's captain cost.
 *
 * These are KOS's economics, so it needs trip:edit and trip:view-economics.
 * Costs often come in after the trip, so any visible trip takes them. The
 * list replaces the trip's costs; captain costs are set only for the boats
 * given.
 */
export const setTripCosts: UseCase<
  {
    tripId: string;
    costs: Parameters<typeof replaceCosts>[2];
    captainCosts?: { tripBoatId: string; cents: number | null }[];
  },
  void
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["edit", "view-economics"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  const boats = await lockTripBoats(ctx.tx, trip.id);
  const onTrip = (id: string | null) => id === null || boats.some((b) => b.id === id);

  const v: RuleViolation[] = [];
  for (const c of input.costs) {
    if (!TRIP_COST_KINDS.includes(c.kind)) {
      v.push({ code: "COST_KIND", message: "Pick what the cost is for.", hard: true });
    }
    if (!wholeCents(c.amountCents)) {
      v.push({ code: "COST_AMOUNT", message: "A cost is whole cents, 0 or more.", hard: true });
    }
    if (!onTrip(c.tripBoatId)) {
      v.push({ code: "COST_BOAT", message: "A cost is on a boat not on this trip.", hard: true });
    }
  }
  for (const c of input.captainCosts ?? []) {
    if (!onTrip(c.tripBoatId) || c.tripBoatId === null) {
      v.push({
        code: "COST_BOAT",
        message: "A captain cost is on a boat not on this trip.",
        hard: true,
      });
    }
    if (c.cents !== null && !wholeCents(c.cents)) {
      v.push({
        code: "COST_AMOUNT",
        message: "A captain cost is whole cents, 0 or more.",
        hard: true,
      });
    }
  }
  if (v.length > 0) throw new RuleError(v);

  const costs = input.costs.map((c) => ({
    kind: c.kind,
    tripBoatId: c.tripBoatId,
    label: c.label?.trim() || null,
    vendor: c.vendor?.trim() || null,
    amountCents: c.amountCents,
  }));
  const { before, after } = await replaceCosts(ctx.tx, trip.id, costs, actorUserId(ctx));
  const captainBefore: { tripBoatId: string; cents: number | null }[] = [];
  for (const c of input.captainCosts ?? []) {
    const boat = boats.find((b) => b.id === c.tripBoatId)!;
    captainBefore.push({ tripBoatId: boat.id, cents: boat.captainCostCents });
    if (boat.captainCostCents !== c.cents) {
      await updateTripBoat(ctx.tx, boat.id, { captainCostCents: c.cents });
    }
  }
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.COSTS_CHANGED,
    // Amounts stay in before/after: brokers read the timeline, and costs are economics.
    summary: "Trip costs updated",
    before: {
      costs: before.map((c) => ({
        kind: c.kind,
        label: c.label,
        vendor: c.vendor,
        amountCents: c.amountCents,
        tripBoatId: c.tripBoatId,
      })),
      captainCosts: captainBefore,
    },
    after: {
      costs: after.map((c) => ({
        kind: c.kind,
        label: c.label,
        vendor: c.vendor,
        amountCents: c.amountCents,
        tripBoatId: c.tripBoatId,
      })),
      captainCosts: input.captainCosts ?? [],
    },
  });
};
