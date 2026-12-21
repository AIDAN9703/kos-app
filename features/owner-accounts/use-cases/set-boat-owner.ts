import { getRates } from "@/features/boats/queries/boat-rates.reads";
import { setBoatRates } from "@/features/boats/use-cases/set-boat-rates";
import { getPayoutAccount } from "@/features/owner-payouts/queries/payouts.reads";
import { saveZelle } from "@/features/owner-payouts/use-cases/save-zelle";
import { getBoatRuleFacts } from "@/features/trips/queries/trip-boats.reads";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { insertOwnerAccount } from "../queries/owner-accounts.writes";
import { changeBoatOwner, correctBoatOwner, requireMayMoveBoats } from "./move-boats";

export interface SetBoatOwnerInput {
  boatId: string;
  /** An existing owner, or `newOwner` to create one. */
  ownerAccountId: string | null;
  newOwner: {
    name: string;
    kind: "INDIVIDUAL" | "BUSINESS";
    contactEmail: string | null;
    contactPhone: string | null;
    /** Their Zelle, when they're paid by Zelle; null for direct deposit (set up in their portal). */
    zelleContact: string | null;
  } | null;
  /** Needed when the boat changes owner: a sale moves its upcoming trips, a correction every trip. */
  mode: "sale" | "correction" | null;
  /** Owner's nets in cents for the boat's rates, by rate id; the rest keep theirs. */
  nets: { rateId: string; ownerNetCents: number | null }[];
}

export interface SetBoatOwnerOutput {
  ownerAccountId: string;
  created: boolean;
  movedTripBoatIds: string[];
}

/**
 * The Set owner sheet's one save (PORTALS 9.8, 7.1). Needs owner:edit and
 * boat:edit; moving the boat to another owner (a sale or "filed under the
 * wrong owner"), a new one included, needs owner:move-boats too, checked
 * before anything is saved (requireMayMoveBoats; moveBoats checks it again).
 * 1. Creates the owner when it's new (their Zelle through saveZelle).
 * 2. Moves the boat with changeBoatOwner (a sale) or correctBoatOwner (filed
 *    under the wrong owner, as with boats KOS fleet only held). Same owner:
 *    no move.
 * 3. Sets the owner's nets on the boat's rates (not on a KOS fleet boat,
 *    which has none). A guest price set by hand, or with no net before,
 *    stays; one that follows the net moves with it (rule 3.2). Changing a
 *    net needs boat:edit-rates (setBoatRates checks it); the door sends no
 *    nets for anyone without it.
 * The invite, when asked for, is the door's, after commit. Lock order: the
 * move's trips and trip boats, then the boat.
 */
export const setBoatOwner: UseCase<SetBoatOwnerInput, SetBoatOwnerOutput> = async (ctx, input) => {
  requireActorCan(ctx.actor, { owner: ["edit"], boat: ["edit"] });
  // Read, not locked: the move locks trips first, then the boat (ARCHITECTURE 2).
  const facts = await getBoatRuleFacts(ctx.tx, [input.boatId]);
  const boat = facts.get(input.boatId);
  if (!boat) throw new AccessDenied("That boat doesn't exist.", 404);
  const current = { id: boat.boatId, ownerAccountId: boat.ownerAccountId };

  // A new owner, or another existing one: the boat moves (a pick of nobody is asked below).
  const moving =
    input.newOwner !== null ||
    (input.ownerAccountId !== null && input.ownerAccountId !== current.ownerAccountId);
  if (moving) {
    if (input.mode === null) {
      throw new InvalidFields({
        mode: ["Say whether the boat was sold or filed under the wrong owner."],
      });
    }
    requireMayMoveBoats(ctx.actor, input.mode);
  }

  let target: { id: string; name: string; isHouse: boolean };
  if (input.newOwner) {
    const o = input.newOwner;
    const id = await insertOwnerAccount(ctx.tx, {
      name: o.name,
      kind: o.kind,
      contactEmail: o.contactEmail,
      contactPhone: o.contactPhone,
      at: ctx.now,
    });
    if (o.zelleContact) await saveZelle(ctx, { ownerAccountId: id, zelleContact: o.zelleContact });
    target = { id, name: o.name, isHouse: false };
  } else {
    const account = input.ownerAccountId
      ? await getPayoutAccount(ctx.tx, input.ownerAccountId)
      : null;
    if (!account)
      throw new InvalidFields({ ownerAccountId: ["Pick the owner, or add a new one."] });
    target = { id: account.id, name: account.name, isHouse: account.isHouse };
  }

  let movedTripBoatIds: string[] = [];
  if (target.id !== current.ownerAccountId) {
    if (input.mode === null) {
      throw new InvalidFields({
        mode: ["Say whether the boat was sold or filed under the wrong owner."],
      });
    }
    const move = input.mode === "sale" ? changeBoatOwner : correctBoatOwner;
    ({ movedTripBoatIds } = await move(ctx, {
      boatIds: [current.id],
      toOwnerAccountId: target.id,
    }));
  }

  if (!target.isHouse && input.nets.length > 0) {
    const rates = await getRates(ctx.tx, current.id, { includeInactive: true });
    const nets = new Map(input.nets.map((n) => [n.rateId, n.ownerNetCents]));
    const unknown = [...nets.keys()].filter((id) => !rates.some((r) => r.id === id));
    if (unknown.length > 0) throw new AccessDenied("A rate isn't on this boat any more.", 404);
    const changed = rates.some((r) => nets.has(r.id) && nets.get(r.id) !== r.ownerNetCents);
    if (changed) {
      await setBoatRates(ctx, {
        boatId: current.id,
        rates: rates.map((r) => ({
          id: r.id,
          unit: r.unit,
          quantity: r.quantity,
          ownerNetCents: nets.has(r.id) ? (nets.get(r.id) ?? null) : r.ownerNetCents,
          // A price set by hand stays, as does one with no net to follow (a KOS fleet
          // boat's, rule 3.4); one that follows the net is worked out again.
          guestPriceCents:
            r.guestPriceSetByStaff || r.ownerNetCents === null ? r.guestPriceCents : null,
          label: r.label,
          isActive: r.isActive,
        })),
      });
    }
  }

  return { ownerAccountId: target.id, created: input.newOwner !== null, movedTripBoatIds };
};
