import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RateUnit } from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockBoat, replaceRates } from "../queries/boat-rates.writes";
import { centsInput, priceFromNet, rateUnit, setByStaff, wholeNumber } from "./rate-inputs";

/**
 * STAFF with boat:edit and boat:edit-rates (the rates and nets set KOS's
 * margin), who see the nets they save (trip:view-economics). The boat's
 * whole set of rates, in the order given.
 * - A guest price left null follows the owner's net (net + the boat's
 *   markup, rounded up to the policy's step, rule 3.2). The editor sends
 *   null for a rate that follows the net (getRates' guestPriceSetByStaff).
 * - A guest price typed in is "set by staff", even when it equals that, and
 *   an owner's new net never changes it (3.4).
 * - Rates missing from the list are deleted, or turned off when a trip was
 *   priced from them. Trips already priced keep their prices: their lines
 *   hold them (3.4).
 * Logged as boat.rates_changed with every rate before and after.
 */
export const setBoatRates: UseCase<
  {
    boatId: string;
    rates: {
      id?: string;
      unit: RateUnit;
      quantity: number;
      ownerNetCents: number | null;
      /** Null = worked out from the net. */
      guestPriceCents: number | null;
      label?: string | null;
      isActive: boolean;
    }[];
  },
  void
> = async (ctx, input) => {
  requireActorCan(
    ctx.actor,
    { boat: ["edit", "edit-rates"], trip: ["view-economics"] },
    "Only an admin can change a boat's rates or the owner's nets."
  );
  const boat = await lockBoat(ctx.tx, input.boatId);
  const policy = await getPolicy(ctx.tx);

  const rows = input.rates.map((r, index) => {
    const field = `rates.${index}`;
    const unit = rateUnit(r.unit, `${field}.unit`);
    const quantity = wholeNumber(r.quantity, `${field}.quantity`, { min: 1 }, "A rate's length");
    const ownerNetCents =
      r.ownerNetCents === null
        ? null
        : centsInput(r.ownerNetCents, `${field}.ownerNetCents`, "The owner's net");
    const fromNet = priceFromNet(ownerNetCents, boat.markupPercent, policy.priceRoundingCents);
    const guestPriceCents =
      r.guestPriceCents === null
        ? fromNet
        : centsInput(r.guestPriceCents, `${field}.guestPriceCents`, "The guest price");
    if (guestPriceCents === null) {
      throw new InvalidFields({
        [`${field}.guestPriceCents`]: [
          "Enter a guest price, or the owner's net to work it out from.",
        ],
      });
    }
    return {
      id: r.id,
      boatId: boat.id,
      unit,
      quantity,
      ownerNetCents,
      guestPriceCents,
      guestPriceSetByStaff: setByStaff(r.guestPriceCents, ownerNetCents),
      label: r.label === undefined ? undefined : r.label?.trim() || null,
      isActive: r.isActive,
      sortOrder: index,
    };
  });

  const { before, after } = await replaceRates(
    ctx.tx,
    boat.id,
    rows,
    actorFields(ctx.actor).actorUserId
  );
  if (JSON.stringify(before) === JSON.stringify(after)) return;

  await logEvent(ctx, {
    boatId: boat.id,
    type: EVENT_TYPES.BOAT_RATES_CHANGED,
    summary: `Rates changed on ${boat.name}`,
    before,
    after,
  });
};
