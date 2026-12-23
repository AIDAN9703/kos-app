import { logEvent } from "@/features/history/log";
import { cleanOfferCode } from "@/features/offers/domain/offer-rules";
import type { OfferTerms } from "@/features/offers/offer.types";
import { getTripOfferTerms } from "@/features/offers/queries/offers.reads";
import { claimOffer } from "@/features/offers/use-cases/claim-offer";
import { removeOffer } from "@/features/offers/use-cases/remove-offer";
import { settleTripBoatPayoutFlow } from "@/features/owner-payouts/use-cases/settle-trip-boat-payout.flow";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorCan, requireActorCan } from "@/shared/lib/auth/actor";
import { RuleError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { discountBpsOfBase, formatCents, payoutHold, tripTotalCents } from "@/shared/money";
import {
  assertOfferLine,
  DISCOUNT_REFUSED,
  isHandDiscount,
  underListPrice,
  type DraftLine,
  type PriceInput,
} from "../domain/pricing";
import { DECISION_HOLDS } from "../domain/attention";
import { getBoatRuleFacts, getTripBoats } from "../queries/trip-boats.reads";
import { updateTripBoat } from "../queries/trip-boats.writes";
import { getAddOnPrices, getLines, getTripOfferId } from "../queries/trip-lines.reads";
import { replacePricedLines } from "../queries/trip-lines.writes";
import { loadPayoutHoldFacts } from "../queries/trip-money.reads";
import type { AddOnSelection, TripBoatRow, TripLineRow, TripRow } from "../trip.types";
import { lineSummary, type PricedBoat, type PricingBoat } from "./price-boats";
import { actorUserId, cancelCheckouts } from "./trip-helpers";

/**
 * Pricing, shared by priceTrip, the guest flows, and the edits that change
 * lines (a boat swapped or dropped, a source change). Every set of lines
 * goes through draftLines, so the one service fee is always rebuilt from the
 * fee base.
 */
export {
  boatsToRedraft,
  lineSummary,
  offerWarnings,
  priceBoats,
  priceInputFromLines,
  pricingWarnings,
} from "./price-boats";

/**
 * The rate card is the floor for anyone who can't discount (rule 13:
 * Operations and brokers): a charter, cleaning or catalog add-on typed under
 * its listed price is refused. Admins and super admins (trip:discount) and
 * the system go lower.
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

// ---------------------------------------------------------------------------
// The code on the trip
// ---------------------------------------------------------------------------

/**
 * The terms of the code on the trip, which every rebuild of its lines passes to draftLines: the
 * offer's own, so the deal stays the same after the offer ends or is turned off. Null without one.
 * The caller holds the trip.
 */
export async function tripOffer(
  ctx: Ctx,
  trip: Pick<TripRow, "id" | "offerId">
): Promise<OfferTerms | null> {
  if (!trip.offerId) return null;
  const terms = await getTripOfferTerms(ctx.tx, trip.id);
  if (!terms) throw new Error(`Trip ${trip.id} has an offer, but its terms are gone`);
  return terms;
}

/** What a reprice did to the trip's code, for trip.priced. Null when it left it alone. */
export interface OfferChange {
  added: string | null;
  removed: string | null;
  /** Why it came off, when it wasn't staff who took it off (takeOffSpentCode). */
  why?: string;
}

const CODE_REFUSED = "Only the KOS team can change a trip's code.";

/**
 * The code a reprice leaves on the trip, from what staff sent (PriceTripInput.offerCode). Left out,
 * or the code it already has: kept as it is, never checked again. Null: taken off. Another code:
 * claimed in its place, against `charterCents` (the new charter before any discount, null while no
 * boat has a price). The claim and the removal refuse a trip that's booked or has a payment on it.
 *
 * Changing it takes trip:edit, which the KOS team has and an outside broker doesn't: a broker
 * prices their client's trip, but can't take KOS's discount off it.
 */
export async function changeTripOffer(
  ctx: Ctx,
  trip: Pick<TripRow, "id" | "offerId">,
  typed: string | null | undefined,
  charterCents: () => number | null
): Promise<{ offer: OfferTerms | null; change: OfferChange | null }> {
  const now = await tripOffer(ctx, trip);
  if (typed === undefined) return { offer: now, change: null };
  if ((typed === null ? null : cleanOfferCode(typed)) === (now?.code ?? null)) {
    return { offer: now, change: null };
  }
  requireActorCan(ctx.actor, { trip: ["edit"] }, CODE_REFUSED);
  if (typed === null) {
    await removeOffer(ctx, { tripId: trip.id });
    return { offer: null, change: { added: null, removed: now!.code } };
  }
  const offer = await claimOffer(ctx, {
    tripId: trip.id,
    code: typed,
    charterCents: charterCents(),
  });
  return { offer, change: { added: offer.code, removed: now?.code ?? null } };
}

/** "HOLIDAY added", "HOLIDAY taken off", "SAIL200 instead of HOLIDAY"; with why, when there's one. */
function offerChangeWords(c: OfferChange): string {
  if (c.added === null) return `${c.removed} taken off${c.why ? `: ${c.why}` : ""}`;
  return c.removed === null ? `${c.added} added` : `${c.added} instead of ${c.removed}`;
}

/** The same as an event of its own, on a trip with no price yet: "Code: HOLIDAY taken off". */
export const offerChangeSummary = (c: OfferChange): string => `Code: ${offerChangeWords(c)}`;

/** What trip.priced records about a hand discount on the new lines. */
interface DiscountCheck {
  discountBps: number;
  /** "admin": this rewrite needed trip:discount; "kept": a discount already given didn't grow. */
  allowedBy: "admin" | "kept";
}

/**
 * Rule 13, on every rewrite of the lines: a hand discount is an admin's
 * (trip:discount). Anyone else may reprice the rest of a trip an admin has
 * discounted, but a cheaper boat, fewer add-ons or a dropped boat can't
 * stretch the discount: its share of the price before any discount is
 * compared, not the amount. The code's line is no part of it: whoever may
 * price a trip may use a code (claimOffer has its own rules), and adding one
 * doesn't make a hand discount already given any bigger. Null when the new
 * lines have no hand discount.
 */
export function checkDiscount(
  ctx: Ctx,
  was: readonly TripLineRow[],
  next: readonly DraftLine[]
): DiscountCheck | null {
  if (!next.some(isHandDiscount)) return null;
  const discountBps = discountBpsOfBase(
    next
      .filter((l) => l.offerId === null)
      .map((l) => ({ kind: l.kind, amountCents: l.unitCents * l.quantity }))
  );
  const grew =
    !was.some(isHandDiscount) ||
    discountBps > discountBpsOfBase(was.filter((l) => l.offerId === null));
  if (grew) requireActorCan(ctx.actor, { trip: ["discount"] }, DISCOUNT_REFUSED);
  return { discountBps, allowedBy: grew ? "admin" : "kept" };
}

/**
 * Writes the lines and logs trip.priced with the lines and totals before and
 * after. Every rewrite goes through the discount rule first (`was`: the
 * lines it started from, default the trip's lines now); a hand discount is
 * recorded in the event, and so is a code put on or taken off (`offer`). The
 * lines must carry the trip's code and no other (assertOfferLine), so no
 * rebuild can lose it or turn it into a hand discount. When the total moved,
 * open checkouts are cancelled (their amount is stale) unless `keepCheckouts`.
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
    offer?: OfferChange | null;
  } = {}
): Promise<{ eventId: string; totalBeforeCents: number; totalAfterCents: number }> {
  assertOfferLine(lines, await getTripOfferId(ctx.tx, trip.id));
  const discount = checkDiscount(ctx, o.was ?? (await getLines(ctx.tx, trip.id)), lines);
  const { before, after } = await replacePricedLines(ctx.tx, trip.id, lines, actorUserId(ctx));
  const totalBeforeCents = tripTotalCents(before);
  const totalAfterCents = tripTotalCents(after);
  const data = { ...o.data, ...discount, ...(o.offer ? { offer: o.offer } : {}) };
  const summary =
    o.summary ??
    (totalBeforeCents === totalAfterCents
      ? `Price updated: ${formatCents(totalAfterCents)}`
      : `Price: ${formatCents(totalBeforeCents)} → ${formatCents(totalAfterCents)}`);
  const eventId = await logEvent(ctx, {
    tripId: trip.id,
    type: EVENT_TYPES.PRICED,
    summary: o.offer ? `${summary} · ${offerChangeWords(o.offer)}` : summary,
    before: { totalCents: totalBeforeCents, lines: before.map(lineSummary) },
    after: { totalCents: totalAfterCents, lines: after.map(lineSummary) },
    data: Object.keys(data).length > 0 ? data : undefined,
  });
  if (totalBeforeCents !== totalAfterCents && !o.keepCheckouts) await cancelCheckouts(ctx, trip);
  return { eventId, totalBeforeCents, totalAfterCents };
}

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

/** Stores each boat's owner pay after pricing (the charter line keeps its rate). */
export async function writePricedBoats(
  ctx: Ctx,
  boats: readonly PricingBoat[],
  priced: readonly PricedBoat[],
  why: string
): Promise<string[]> {
  const ownerPayChanged: string[] = [];
  for (const p of priced) {
    const b = boats.find((x) => x.row.id === p.tripBoatId)!;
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
