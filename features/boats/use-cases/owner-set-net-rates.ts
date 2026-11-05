import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RateUnit } from "@/shared/domain/values";
import { actorFields } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents, guestPriceFromNet } from "@/shared/money";
import { rateLength } from "../boat-presentation";
import { getRates } from "../queries/boat-rates.reads";
import { lockBoat, replaceRates } from "../queries/boat-rates.writes";
import { centsInput, rateUnit, wholeNumber } from "./rate-inputs";

/** A rate as it will be saved. No id = a new rate. */
interface RateRow {
  id?: string;
  unit: RateUnit;
  quantity: number;
  ownerNetCents: number | null;
  guestPriceCents: number;
  guestPriceSetByStaff: boolean;
  isActive: boolean;
  sortOrder: number;
}

/** One rate the owner changed, for the event and the team's notice. */
interface NetChange {
  unit: RateUnit;
  quantity: number;
  added: boolean;
  netBefore: number | null;
  netAfter: number;
  guestBefore: number | null;
  guestAfter: number;
  /** Staff set this guest price by hand, so the new net didn't move it. */
  guestKept: boolean;
}

/**
 * The OWNER of the boat (not a manager: managers see no money, rule 11.5)
 * sets their net rates from the portal.
 * - Each listed length gets the new net. A length the boat has no rate for
 *   yet becomes a new active rate. Rates not listed are left as they are.
 * - A length KOS turned off is refused (InvalidFields on its row): a net
 *   saved there would never apply, so the owner asks the team instead.
 * - The guest price follows the net (net + markup, rounded up), unless staff
 *   set it by hand: then it stays (rule 3.4).
 * - New rates apply to new trips only: priced trips keep their lines.
 * - There's no review queue. Staff get a notice after commit that asks them
 *   to check the margin.
 * Returns staffNotified: false when nothing changed.
 */
export const ownerSetNetRates: UseCase<
  { boatId: string; rates: { unit: RateUnit; quantity: number; ownerNetCents: number }[] },
  { staffNotified: boolean }
> = async (ctx, input) => {
  const actor = ctx.actor;
  if (actor.kind !== "OWNER")
    throw new AccessDenied("Only the boat's owner can set its net rates.");
  if (actor.role !== "OWNER") throw new AccessDenied("Only the owner can change the boat's rates.");
  const boat = await lockBoat(ctx.tx, input.boatId);
  if (boat.ownerAccountId !== actor.ownerAccountId)
    throw new AccessDenied("That boat isn't yours.", 404);

  const policy = await getPolicy(ctx.tx);
  const current = await getRates(ctx.tx, boat.id, { includeInactive: true });
  const next: RateRow[] = current.map((r) => ({
    id: r.id,
    unit: r.unit,
    quantity: r.quantity,
    ownerNetCents: r.ownerNetCents,
    guestPriceCents: r.guestPriceCents,
    guestPriceSetByStaff: r.guestPriceSetByStaff,
    isActive: r.isActive,
    sortOrder: r.sortOrder,
  }));
  let nextSort = Math.max(0, ...current.map((r) => r.sortOrder + 1));
  const changes: NetChange[] = [];

  const turnedOff: Record<string, string[]> = {};
  input.rates.forEach((r, index) => {
    if (current.some((x) => !x.isActive && x.unit === r.unit && x.quantity === r.quantity)) {
      turnedOff[`rates.${index}.quantity`] = [
        "This trip length is turned off. Ask the KOS team to turn it back on.",
      ];
    }
  });
  if (Object.keys(turnedOff).length > 0) throw new InvalidFields(turnedOff);

  input.rates.forEach((r, index) => {
    const field = `rates.${index}`;
    const unit = rateUnit(r.unit, `${field}.unit`);
    const quantity = wholeNumber(r.quantity, `${field}.quantity`, { min: 1 }, "A rate's length");
    const net = centsInput(r.ownerNetCents, `${field}.ownerNetCents`, "Your net");
    const fromNet = guestPriceFromNet(net, boat.markupPercent, policy.priceRoundingCents);
    const existing = next.find((x) => x.unit === unit && x.quantity === quantity);
    if (!existing) {
      next.push({
        unit,
        quantity,
        ownerNetCents: net,
        guestPriceCents: fromNet,
        guestPriceSetByStaff: false,
        isActive: true,
        sortOrder: nextSort++,
      });
      changes.push({
        unit,
        quantity,
        added: true,
        netBefore: null,
        netAfter: net,
        guestBefore: null,
        guestAfter: fromNet,
        guestKept: false,
      });
      return;
    }
    const guestAfter = existing.guestPriceSetByStaff ? existing.guestPriceCents : fromNet;
    if (existing.ownerNetCents === net && existing.guestPriceCents === guestAfter) return;
    changes.push({
      unit,
      quantity,
      added: false,
      netBefore: existing.ownerNetCents,
      netAfter: net,
      guestBefore: existing.guestPriceCents,
      guestAfter,
      guestKept: existing.guestPriceSetByStaff,
    });
    existing.ownerNetCents = net;
    existing.guestPriceCents = guestAfter;
  });
  if (changes.length === 0) return { staffNotified: false };

  const { before, after } = await replaceRates(
    ctx.tx,
    boat.id,
    next.map((r) => ({ ...r, boatId: boat.id })),
    actorFields(actor).actorUserId
  );
  const eventId = await logEvent(ctx, {
    boatId: boat.id,
    ownerAccountId: boat.ownerAccountId,
    type: EVENT_TYPES.BOAT_OWNER_RATES_CHANGED,
    summary: `The owner changed the net rates on ${boat.name}`,
    before,
    after,
    data: { changes },
  });

  const kept = changes.some((c) => c.guestKept);
  ctx.after(() =>
    alertTeam({
      kind: "owner_rates_changed",
      subject: `${boat.name}: the owner changed their net rates`,
      heading: `The owner of ${boat.name} changed their net rates`,
      lines: changes.map((c) => ({
        label: rateLength(c.unit, c.quantity),
        value: describeChange(c),
      })),
      note: kept
        ? "Some guest prices were set by hand and didn't move with the net. Check the margin on those rates. New rates apply to new trips only."
        : "Guest prices followed the net at the boat's markup. New rates apply to new trips only.",
      link: `/admin/boats/${boat.id}`,
      dedupeKey: `team:owner_rates_changed:${boat.id}:${eventId}`,
    })
  );
  return { staffNotified: true };
};

function describeChange(c: NetChange): string {
  const net = c.added
    ? `New rate, net ${formatCents(c.netAfter)}`
    : `Net ${c.netBefore === null ? "not set" : formatCents(c.netBefore)} → ${formatCents(c.netAfter)}`;
  const guest = c.guestKept
    ? `guest price ${formatCents(c.guestAfter)} kept (set by staff): check the margin`
    : `guest price ${c.guestBefore === null || c.guestBefore === c.guestAfter ? "" : `${formatCents(c.guestBefore)} → `}${formatCents(c.guestAfter)}`;
  return `${net} · ${guest}`;
}
