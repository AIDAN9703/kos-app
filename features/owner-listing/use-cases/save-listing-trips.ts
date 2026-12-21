import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { getRates } from "@/features/boats/queries/boat-rates.reads";
import { lockBoat, replaceRates } from "@/features/boats/queries/boat-rates.writes";
import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RateUnit } from "@/shared/domain/values";
import { actorFields } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { guestPriceFromNet } from "@/shared/money";
import { TRIP_LENGTHS } from "../listing.constants";
import { setTripTerms } from "../queries/listing.writes";

/** A rate as replaceRates saves it. No id = a new rate. */
interface RateRow {
  id?: string;
  unit: RateUnit;
  quantity: number;
  ownerNetCents: number | null;
  guestPriceCents: number;
  guestPriceSetByStaff: boolean;
  label?: string | null;
  isActive: boolean;
  sortOrder: number;
}

const isListedLength = (r: { unit: RateUnit; quantity: number }) =>
  r.unit === "HOUR" && (TRIP_LENGTHS as readonly number[]).includes(r.quantity);

/**
 * The "Trips and prices" step of List your boat, by the OWNER of the boat's
 * account. It writes boat_rate (rule 3.2):
 * - each length ticked gets the owner's net, and a guest price that follows
 *   it (net + the boat's markup, rounded up), unless staff set that price by
 *   hand (3.4);
 * - a listed length that's unticked is turned off, never deleted, so trips
 *   priced from it keep their link;
 * - lengths staff added (days, weeks, other hours) are left alone.
 * The captain and fuel answers are saved in the same transaction. Logged as
 * boat.owner_rates_changed. Once the listing is live, the team is told so
 * they can check the margin; before that, staff see it when they turn it on.
 * The door checks it's the person's own self-listed boat.
 */
export const saveListingTrips: UseCase<
  {
    boatId: string;
    trips: { hours: number; netCents: number }[];
    captainArrangement: string;
    fuelIncluded: boolean;
  },
  void
> = async (ctx, input) => {
  const actor = ctx.actor;
  if (actor.kind !== "OWNER" || actor.role !== "OWNER") {
    throw new AccessDenied("Only the boat's owner sets what it earns.");
  }
  const boat = await lockBoat(ctx.tx, input.boatId);
  if (boat.ownerAccountId !== actor.ownerAccountId) {
    throw new AccessDenied("That listing isn't yours or no longer exists.", 404);
  }
  const wanted = new Map<number, number>();
  input.trips.forEach((t, index) => {
    if (!(TRIP_LENGTHS as readonly number[]).includes(t.hours)) {
      throw new InvalidFields({ [`trips.${index}.hours`]: ["Pick a listed length."] });
    }
    if (!Number.isSafeInteger(t.netCents) || t.netCents < 0) {
      throw new InvalidFields({ [`trips.${index}.rate`]: ["Check the amount."] });
    }
    wanted.set(t.hours, t.netCents);
  });
  if (wanted.size === 0) throw new InvalidFields({ trips: ["Add at least one trip length."] });

  const policy = await getPolicy(ctx.tx);
  const fromNet = (net: number) =>
    guestPriceFromNet(net, boat.markupPercent, policy.priceRoundingCents);
  const current = await getRates(ctx.tx, boat.id, { includeInactive: true });

  const next: RateRow[] = current.map((r) => {
    const row: RateRow = {
      id: r.id,
      unit: r.unit,
      quantity: r.quantity,
      ownerNetCents: r.ownerNetCents,
      guestPriceCents: r.guestPriceCents,
      guestPriceSetByStaff: r.guestPriceSetByStaff,
      isActive: r.isActive,
      sortOrder: r.sortOrder,
    };
    if (!isListedLength(r)) return row;
    const net = wanted.get(r.quantity);
    if (net === undefined) return { ...row, isActive: false };
    return {
      ...row,
      ownerNetCents: net,
      guestPriceCents: r.guestPriceSetByStaff ? r.guestPriceCents : fromNet(net),
      isActive: true,
    };
  });
  const have = new Set(current.filter(isListedLength).map((r) => r.quantity));
  const shortest = Math.min(...wanted.keys());
  for (const hours of [...wanted.keys()].sort((a, b) => a - b)) {
    if (have.has(hours)) continue;
    const net = wanted.get(hours)!;
    next.push({
      unit: "HOUR",
      quantity: hours,
      ownerNetCents: net,
      guestPriceCents: fromNet(net),
      guestPriceSetByStaff: false,
      label: `${hours} hours`,
      isActive: true,
      sortOrder:
        hours === shortest ? 0 : TRIP_LENGTHS.indexOf(hours as (typeof TRIP_LENGTHS)[number]) + 1,
    });
  }

  await setTripTerms(ctx.tx, boat.id, {
    captainArrangement: input.captainArrangement,
    fuelIncluded: input.fuelIncluded,
  });
  const { before, after } = await replaceRates(
    ctx.tx,
    boat.id,
    next.map((r) => ({ ...r, boatId: boat.id })),
    actorFields(actor).actorUserId
  );
  if (before === after) return;

  const eventId = await logEvent(ctx, {
    boatId: boat.id,
    ownerAccountId: boat.ownerAccountId,
    type: EVENT_TYPES.BOAT_OWNER_RATES_CHANGED,
    summary: `The owner changed the trips and rates on ${boat.name}`,
    before,
    after,
  });
  if (boat.listingStatus !== "APPROVED") return;
  // No amounts: team alerts carry none (the boat's rates show the nets).
  const lengths = [...wanted.keys()].sort((a, b) => a - b);
  const lines = [{ label: "Trip lengths", value: lengths.map((h) => `${h} hours`).join(", ") }];
  ctx.after(() =>
    alertTeam({
      kind: "owner_rates_changed",
      subject: `${boat.name}: the owner changed their trips and rates`,
      heading: `The owner of ${boat.name} changed their trips and rates`,
      lines,
      note: "Guest prices follow the net at the boat's markup, except ones staff set by hand. Check the margin. New rates apply to new trips only.",
      figures: "boat",
      link: `/admin/boats/${boat.id}`,
      dedupeKey: `team:owner_rates_changed:${boat.id}:${eventId}`,
    })
  );
};
