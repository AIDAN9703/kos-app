import { logEvent } from "@/features/history/log";
import { settleTripBoatPayoutFlow } from "@/features/owner-payouts/use-cases/settle-trip-boat-payout.flow";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorCan, requireActorCan } from "@/shared/lib/auth/actor";
import { RuleError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import {
  discountBpsOfBase,
  formatCents,
  payoutHold,
  tripTotalCents,
  type PayoutHold,
} from "@/shared/money";
import {
  DISCOUNT_REFUSED,
  underListPrice,
  type DraftLine,
  type PriceInput,
} from "../domain/pricing";
import { getBoatRuleFacts, getTripBoats } from "../queries/trip-boats.reads";
import { updateTripBoat } from "../queries/trip-boats.writes";
import { getAddOnPrices, getLines } from "../queries/trip-lines.reads";
import { replacePricedLines } from "../queries/trip-lines.writes";
import { loadPayoutHoldFacts } from "../queries/trip-money.reads";
import type { AddOnSelection, TripBoatRow, TripLineRow, TripRow } from "../trip.types";
import { lineSummary, type PricedBoat, type PricingBoat } from "./price-boats";
import { actorUserId, cancelCheckouts } from "./trip-helpers";

/**
 * Pricing, shared by priceTrip, the guest flows, and the edits that change
 * lines (a boat swapped or dropped, a channel change). Every set of lines
 * goes through draftLines, so the one service fee is always rebuilt from the
 * fee base.
 */
export {
  boatsToRedraft,
  lineSummary,
  priceBoats,
  priceInputFromLines,
  pricingWarnings,
  type PricedBoat,
  type PricingBoat,
} from "./price-boats";

/**
 * The rate card is the floor for staff who can't discount (rule 13: a
 * broker): a charter, cleaning or catalog add-on typed under its listed
 * price is refused. The team (trip:discount) and the system go lower.
 */
export function rateCardFloor(ctx: Ctx): boolean {
  return !actorCan(ctx.actor, { trip: ["discount"] });
}

/** The trip's active boats, in order, with their rule facts and rates. */
export async function loadPricingBoats(ctx: Ctx, tripId: string): Promise<PricingBoat[]> {
  const rows = await getTripBoats(ctx.tx, tripId);
  const facts = await getBoatRuleFacts(
    ctx.tx,
    rows.map((r) => r.boatId)
  );
  return rows.map(({ boatName, ownerIsHouse, turnaroundMinutes: _t, crew: _c, ...row }) => {
    const f = facts.get(row.boatId);
    if (!f) throw new Error(`Boat ${row.boatId} of trip boat ${row.id} has no rule facts`);
    return { row, boatName, ownerIsHouse, facts: f };
  });
}

/**
 * The add-on lines for these picks. A catalog add-on is priced for the boat
 * it's on (the boat's price, else the catalog's; nothing for a complimentary
 * one), and its cost to KOS is the unit cost × quantity. Staff may override
 * the price (a broker only upward: rateCardFloor), or add a one-off with a
 * label and a price. A broker may keep an add-on the trip already has
 * (`current`) at its price, no more of it. A guest may only pick add-ons the
 * boat offers, at the boat's price.
 */
export async function resolveAddOns(
  ctx: Ctx,
  picks: readonly AddOnSelection[],
  boats: readonly PricingBoat[],
  mode: "staff" | "guest",
  current: readonly TripLineRow[] = []
): Promise<PriceInput["addOns"]> {
  const boatOf = new Map(boats.map((b) => [b.row.id, b.row.boatId]));
  const prices = await getAddOnPrices(
    ctx.tx,
    picks.map((p) => p.addOnId).filter((id): id is string => id !== null),
    boats.map((b) => b.row.boatId)
  );
  const bad = (message: string): never => {
    throw new RuleError([{ code: "ADD_ON", message, hard: true }]);
  };
  const floor = mode === "staff" && rateCardFloor(ctx);
  return picks.map((p) => {
    if (!Number.isSafeInteger(p.quantity) || p.quantity < 1) {
      bad("An add-on's quantity must be a whole number, 1 or more.");
    }
    if (p.tripBoatId !== null && !boatOf.has(p.tripBoatId))
      bad("That add-on is on a boat not on this trip.");
    const boatId = p.tripBoatId === null ? null : boatOf.get(p.tripBoatId)!;
    if (p.addOnId === null) {
      if (mode === "guest") bad("Pick add-ons from the list.");
      const label = p.label?.trim();
      if (!label || p.unitCents === undefined) bad("A one-off add-on needs a name and a price.");
      return {
        tripBoatId: p.tripBoatId,
        addOnId: null,
        label: label!,
        quantity: p.quantity,
        unitCents: p.unitCents!,
        kosCostCents: null,
        vendor: null,
      };
    }
    const price = prices.get(`${boatId ?? ""}:${p.addOnId}`) ?? prices.get(`:${p.addOnId}`);
    if (!price) return bad("That add-on isn't in the catalog.");
    if (mode === "guest" && (!price.offered || !price.active))
      bad(`${price.name} isn't offered on this boat.`);
    const listCents = price.complimentary ? 0 : price.priceCents;
    const unitCents = mode === "staff" && p.unitCents !== undefined ? p.unitCents : listCents;
    if (unitCents === null) return bad(`${price.name} has no price yet: enter one.`);
    const kept = current.some(
      (l) =>
        l.kind === "ADD_ON" &&
        l.addOnId === price.addOnId &&
        l.tripBoatId === p.tripBoatId &&
        l.unitCents === unitCents &&
        l.quantity >= p.quantity
    );
    const under = floor && !kept ? underListPrice(price.name, unitCents, listCents) : [];
    if (under.length > 0) throw new RuleError(under);
    return {
      tripBoatId: p.tripBoatId,
      addOnId: price.addOnId,
      label: (mode === "staff" ? p.label?.trim() : undefined) || price.name,
      quantity: p.quantity,
      unitCents,
      kosCostCents: price.costCents === null ? null : price.costCents * p.quantity,
      vendor: price.vendor,
    };
  });
}

/** What trip.priced records about a discount on the new lines. */
export interface DiscountCheck {
  discountBps: number;
  /** "admin": this rewrite needed trip:discount; "kept": a discount already given didn't grow. */
  allowedBy: "admin" | "kept";
}

const isDiscount = (l: { kind: string }) => l.kind === "DISCOUNT";

/**
 * Rule 13, on every rewrite of the lines: a discount is the team's
 * (trip:discount). A broker may reprice the rest of a trip the team has
 * discounted, but a cheaper boat, fewer add-ons or a dropped boat can't
 * stretch the discount: its share of what it comes off is compared, not the
 * amount. Null when the new lines have no discount.
 */
export function checkDiscount(
  ctx: Ctx,
  was: readonly TripLineRow[],
  next: readonly DraftLine[]
): DiscountCheck | null {
  if (!next.some(isDiscount)) return null;
  const discountBps = discountBpsOfBase(
    next.map((l) => ({ kind: l.kind, amountCents: l.unitCents * l.quantity }))
  );
  const grew = !was.some(isDiscount) || discountBps > discountBpsOfBase(was);
  if (grew) requireActorCan(ctx.actor, { trip: ["discount"] }, DISCOUNT_REFUSED);
  return { discountBps, allowedBy: grew ? "admin" : "kept" };
}

/**
 * Writes the lines and logs trip.priced with the lines and totals before and
 * after. Every rewrite goes through the discount rule first (`was`: the
 * lines it started from, default the trip's lines now); a discount is
 * recorded in the event. When the total moved, open checkouts are
 * cancelled (their amount is stale) unless `keepCheckouts`.
 */
export async function writePricedLines(
  ctx: Ctx,
  trip: Pick<TripRow, "id" | "stage">,
  lines: DraftLine[],
  o: {
    summary?: string;
    data?: Record<string, unknown>;
    keepCheckouts?: boolean;
    was?: readonly TripLineRow[];
  } = {}
): Promise<{ eventId: string; totalBeforeCents: number; totalAfterCents: number }> {
  const discount = checkDiscount(ctx, o.was ?? (await getLines(ctx.tx, trip.id)), lines);
  const { before, after } = await replacePricedLines(ctx.tx, trip.id, lines, actorUserId(ctx));
  const totalBeforeCents = tripTotalCents(before);
  const totalAfterCents = tripTotalCents(after);
  const data = discount ? { ...o.data, ...discount } : o.data;
  const eventId = await logEvent(ctx, {
    tripId: trip.id,
    type: EVENT_TYPES.PRICED,
    summary:
      o.summary ??
      (totalBeforeCents === totalAfterCents
        ? `Price updated: ${formatCents(totalAfterCents)}`
        : `Price: ${formatCents(totalBeforeCents)} → ${formatCents(totalAfterCents)}`),
    before: { totalCents: totalBeforeCents, lines: before.map(lineSummary) },
    after: { totalCents: totalAfterCents, lines: after.map(lineSummary) },
    data,
  });
  if (totalBeforeCents !== totalAfterCents && !o.keepCheckouts) await cancelCheckouts(ctx, trip);
  return { eventId, totalBeforeCents, totalAfterCents };
}

/** The holds only a person's decision on owner pay lifts (ARCHITECTURE section 3). */
const DECISION_HOLDS: readonly PayoutHold[] = [
  "CANCELLED_AWAITING_DECISION",
  "DROPPED_AWAITING_DECISION",
  "REFUNDED_BEFORE_TRIP",
];

/**
 * Sets a boat's owner pay, logs trip.owner_pay_set, and after commit settles
 * what the owner holds against it. True when it wrote.
 * - By hand (setOwnerPay, priceTrip with trip:owner-pay): a decision. It
 *   stamps owner_pay_set_at even at the same amount, which lifts a payout
 *   hold, and records who set it.
 * - From rates (a new boat's net, a new owner after a swap): not a decision.
 *   It is skipped while a decision hold is on the boat (only a person lifts
 *   it), and an amount cleared this way leaves owner_pay_set_at empty, so the
 *   boat still reads as never set.
 */
export async function writeOwnerPay(
  ctx: Ctx,
  boat: Pick<TripBoatRow, "id" | "tripId" | "ownerPayCents" | "ownerAccountId">,
  cents: number | null,
  o: { byHand: boolean; boatName: string; note?: string | null; why: string }
): Promise<boolean> {
  if (!o.byHand) {
    const facts = (await loadPayoutHoldFacts(ctx.tx, [boat.id])).get(boat.id);
    const hold = facts ? payoutHold(facts) : null;
    if (hold !== null && DECISION_HOLDS.includes(hold)) return false;
  }
  await updateTripBoat(ctx.tx, boat.id, {
    ownerPayCents: cents,
    ownerPaySetAt: o.byHand || cents !== null ? ctx.now : null,
    ownerPaySetByUserId: o.byHand ? actorUserId(ctx) : null,
  });
  await logEvent(ctx, {
    tripId: boat.tripId,
    tripBoatId: boat.id,
    ownerAccountId: boat.ownerAccountId,
    type: EVENT_TYPES.OWNER_PAY_SET,
    // The amounts stay in before/after: brokers read the timeline, and owner pay is economics.
    summary: `Owner pay ${cents === null ? "cleared" : "set"} for ${o.boatName}${o.byHand ? "" : " (from rates)"}`,
    content: o.note ?? null,
    before: { ownerPayCents: boat.ownerPayCents },
    after: { ownerPayCents: cents, byHand: o.byHand },
  });
  ctx.after(() => settleTripBoatPayoutFlow(boat.id, o.why));
  return true;
}

/** Stores each boat's rate and owner pay after pricing. */
export async function writePricedBoats(
  ctx: Ctx,
  boats: readonly PricingBoat[],
  priced: readonly PricedBoat[],
  why: string
): Promise<string[]> {
  const ownerPayChanged: string[] = [];
  for (const p of priced) {
    const b = boats.find((x) => x.row.id === p.tripBoatId)!;
    if (b.row.rateId !== p.rateId) await updateTripBoat(ctx.tx, b.row.id, { rateId: p.rateId });
    if (
      p.ownerPay &&
      (await writeOwnerPay(ctx, b.row, p.ownerPay.cents, {
        byHand: p.ownerPay.byHand,
        boatName: b.boatName,
        why,
      }))
    ) {
      ownerPayChanged.push(b.row.id);
    }
  }
  return ownerPayChanged;
}
