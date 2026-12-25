import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { moveTripBoatBusy } from "@/features/availability/use-cases/move-trip-boat-busy";
import { logEvent } from "@/features/history/log";
import { assertRegionTakesNew } from "@/features/settings/use-cases/region-guard";
import { lockTrip, markFiguresStaleForBoat } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { getRegionAndTurnaround, openTripsOn, tripBusyToRepad } from "../queries/boat-busy.reads";
import { placeLabel } from "../boat-place";
import { touchesRateSettings } from "../domain/boat-money";
import { getRates } from "../queries/boat-rates.reads";
import {
  approveListing,
  lockBoat,
  replaceRates,
  updateBoatBookingColumns,
  type BoatBookingPatch,
  type LockedBoat,
} from "../queries/boat-rates.writes";
import { centsInput, priceFromNet, wholeNumber } from "./rate-inputs";
import { insuranceOnNewClock, moveTripsWithBoat, planRegionMove } from "./region-move";

const MINUTE_MS = 60_000;

const FIELD_LABELS: Record<keyof BoatBookingPatch, string> = {
  regionId: "region",
  markupPercent: "markup",
  cleaningFeeCents: "cleaning fee",
  operatingStartMinute: "operating hours",
  operatingEndMinute: "operating hours",
  advanceNoticeHours: "advance notice",
  turnaroundMinutes: "turnaround",
  minRentalHours: "minimum hours",
  insuranceExpiry: "insurance expiry",
  instantBook: "Instant Book",
  active: "live on the site",
  capacity: "passenger limit",
  feedTokenVersion: "calendar feed links",
};

/**
 * The boat after the patch, checked field by field (InvalidFields, for the boat form). Whether the
 * region is there and takes boats is assertRegionTakesNew's.
 */
function checkPatch(boat: LockedBoat, patch: BoatBookingPatch): void {
  const next = { ...boat, ...definedOnly(patch) };
  if (patch.markupPercent !== undefined) {
    wholeNumber(patch.markupPercent, "markupPercent", { min: 0, max: 50 }, "The markup");
  }
  if (patch.cleaningFeeCents != null) {
    centsInput(patch.cleaningFeeCents, "cleaningFeeCents", "The cleaning fee");
  }
  if (patch.advanceNoticeHours != null) {
    wholeNumber(patch.advanceNoticeHours, "advanceNoticeHours", { min: 0 }, "Advance notice");
  }
  if (patch.turnaroundMinutes !== undefined) {
    wholeNumber(patch.turnaroundMinutes, "turnaroundMinutes", { min: 0, max: 1440 }, "Turnaround");
  }
  if (patch.minRentalHours != null) {
    wholeNumber(patch.minRentalHours, "minRentalHours", { min: 1 }, "Minimum hours");
  }
  if (patch.capacity !== undefined) {
    wholeNumber(patch.capacity, "capacity", { min: 1 }, "The passenger limit");
  }
  if (patch.feedTokenVersion !== undefined) {
    // Going back would bring retired feed links back to life.
    wholeNumber(
      patch.feedTokenVersion,
      "feedTokenVersion",
      { min: boat.feedTokenVersion },
      "The feed version"
    );
  }
  if (
    patch.insuranceExpiry != null &&
    !(patch.insuranceExpiry instanceof Date && !Number.isNaN(patch.insuranceExpiry.getTime()))
  ) {
    throw new InvalidFields({ insuranceExpiry: ["Enter a real date."] });
  }
  const start = next.operatingStartMinute;
  const end = next.operatingEndMinute;
  if (start !== null || end !== null) {
    const ok =
      start !== null &&
      end !== null &&
      Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      start < end &&
      end <= 1440;
    if (!ok) {
      throw new InvalidFields({
        operatingStartMinute: ["Operating hours need a start before the end, or neither."],
      });
    }
  }
  if (next.active && next.regionId === null) {
    throw new InvalidFields({ regionId: ["Set the boat's region before it goes live."] });
  }
  // Only as it's turned on: one already live with no location still saves its other settings.
  if (patch.active === true && !boat.active && !placeLabel(boat.locationLabel)) {
    const message = "Set where the boat leaves from before it goes live.";
    throw new InvalidFields({ locationLabel: [message] }, message);
  }
}

function definedOnly(patch: BoatBookingPatch): BoatBookingPatch {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
}

/**
 * STAFF with boat:edit. The boat's booking settings: region, markup,
 * cleaning fee, hours, notice, turnaround, insurance, Instant Book, live.
 * The markup and the cleaning fee set what KOS keeps: they need
 * boat:edit-rates too.
 * - A live boat needs a region (the boat_live_requires_region CHECK), and
 *   somewhere it leaves from (location_label) to be turned on.
 * - A boat can't move into a switched-off region, or go live in one
 *   (assertRegionTakesNew). One already there keeps its other settings.
 * - A new region takes the boat's open trips with it, so a trip and its boat
 *   keep one region and one clock. It's refused, naming what to sort out,
 *   when a trip has another boat too, or when a trip's or a block's times
 *   would read differently there (region-move.ts).
 * - A new region moves the time zone of the boat's closed trips that have no
 *   region of their own, so their stored figures are marked behind
 *   (markFiguresStaleForBoat).
 * - The insurance keeps its calendar day on the new region's clock.
 * - Turning on a listing an owner made approves it in the same step: there
 *   is no review queue (rule 3.4), and the CHECK needs it approved to be live.
 * - A new markup moves every guest price that follows the owner's net (3.2).
 *   Prices staff set by hand stay. Trips already priced keep their lines.
 * - A new turnaround re-pads the busy rows of the boat's trips that still
 *   guard time (5.1, moveTripBoatBusy). A trip that no longer fits refuses
 *   the change with SlotTakenError, naming the trips it clashes with.
 * Logged as boat.settings_changed (and boat.rates_changed when prices moved).
 */
export const updateBoatBookingSettings: UseCase<
  { boatId: string; patch: BoatBookingPatch },
  void
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { boat: ["edit"] });
  if (touchesRateSettings(input.patch)) {
    requireActorCan(
      ctx.actor,
      { boat: ["edit-rates"] },
      "Only an admin can change a boat's rates, margin or cleaning fee."
    );
  }
  const lockedTripIds = await lockTripsFirst(ctx, input.boatId, input.patch);
  const boat = await lockBoat(ctx.tx, input.boatId);
  checkPatch(boat, input.patch);
  const { regionId } = input.patch;
  const moving = regionId !== undefined && regionId !== boat.regionId;
  const movingIn = moving && regionId !== null;
  const goingLive = input.patch.active === true && !boat.active;
  if (movingIn || goingLive) {
    await assertRegionTakesNew(
      ctx.tx,
      regionId ?? boat.regionId,
      "boats",
      ctx.actor.kind === "STAFF" ? "staff" : "public"
    );
  }
  const move = moving ? await planRegionMove(ctx, boat, regionId, lockedTripIds) : null;
  const patch: BoatBookingPatch = { ...input.patch };
  if (move && patch.insuranceExpiry === undefined && boat.insuranceExpiry !== null) {
    patch.insuranceExpiry = insuranceOnNewClock(boat.insuranceExpiry, move.from, move.to.timezone);
  }
  const userId = actorFields(ctx.actor).actorUserId;

  const approving =
    input.patch.active === true && !boat.active && boat.listingStatus !== "APPROVED";
  if (approving) await approveListing(ctx.tx, boat.id, { userId, at: ctx.now });

  const { before, after } = await updateBoatBookingColumns(ctx.tx, boat.id, patch);
  if (move) await moveTripsWithBoat(ctx, boat, move);
  const repadded =
    after.turnaroundMinutes !== undefined
      ? await repadTripBusy(ctx, boat.id, after.turnaroundMinutes)
      : [];
  const changed = Object.keys(after) as (keyof BoatBookingPatch)[];
  if (changed.length > 0) {
    // The insurance's new moment is the same day: only what was asked for is named.
    const asked = changed.filter((k) => input.patch[k] !== undefined);
    const what = [...new Set(asked.map((k) => FIELD_LABELS[k]))].join(", ");
    const data = {
      ...(approving ? { listingApproved: true, listingStatusBefore: boat.listingStatus } : {}),
      ...(repadded.length > 0 ? { repaddedTripBoatIds: repadded } : {}),
      ...(move && move.trips.length > 0 ? { movedTripIds: move.trips.map((t) => t.tripId) } : {}),
    };
    await logEvent(ctx, {
      boatId: boat.id,
      type: EVENT_TYPES.BOAT_SETTINGS_CHANGED,
      summary: `Booking settings changed on ${boat.name}: ${what}${approving ? " (listing approved)" : ""}`,
      before,
      after,
      data: Object.keys(data).length > 0 ? data : undefined,
    });
  }

  if (after.markupPercent !== undefined) {
    await repriceFromNet(ctx, boat, after.markupPercent, userId);
  }
};

/**
 * Locks, in id order, the trips the change will write: those whose busy rows
 * a new turnaround re-pads, and the open ones a new region takes along. Trips
 * come first in the lock order (ARCHITECTURE 2), so this runs before the boat
 * is locked. Nothing when neither is changing (or the turnaround isn't valid:
 * checkPatch refuses it next). A trip deleted meanwhile (an abandoned Instant
 * Book) is skipped. One booked meanwhile is locked by moveTripBoatBusy itself
 * when it's re-padded, and refuses a new region (planRegionMove). Returns the
 * trips it locked.
 */
async function lockTripsFirst(
  ctx: Ctx,
  boatId: string,
  { turnaroundMinutes, regionId }: BoatBookingPatch
): Promise<Set<string>> {
  const locked = new Set<string>();
  if (turnaroundMinutes === undefined && regionId === undefined) return locked;
  const current = await getRegionAndTurnaround(ctx.tx, boatId);
  if (current === null) return locked;
  const repads =
    turnaroundMinutes !== undefined &&
    Number.isSafeInteger(turnaroundMinutes) &&
    turnaroundMinutes >= 0 &&
    turnaroundMinutes !== current.turnaroundMinutes;
  const moves = regionId !== undefined && regionId !== current.regionId;

  const rows = [
    ...(repads ? await tripBusyToRepad(ctx.tx, boatId, ctx.now, turnaroundMinutes) : []),
    ...(moves ? await openTripsOn(ctx.tx, boatId) : []),
  ];
  for (const tripId of [...new Set(rows.map((r) => r.tripId))].sort()) {
    try {
      await lockTrip(ctx.tx, tripId);
      locked.add(tripId);
    } catch (error) {
      if (!(error instanceof AccessDenied)) throw error;
    }
  }
  if (moves) await markFiguresStaleForBoat(ctx.tx, boatId);
  return locked;
}

/**
 * Re-pads the boat's trip busy rows to the new turnaround, in trip boat id
 * order (moveTripBoatBusy keeps each row's kind and expiry). Returns the trip
 * boats whose rows moved. The blocks are re-padded right after, in the same
 * transaction (availability's updateBoatBookingSettingsWithBlocks).
 */
async function repadTripBusy(
  ctx: Ctx,
  boatId: string,
  turnaroundMinutes: number
): Promise<string[]> {
  const rows = await tripBusyToRepad(ctx.tx, boatId, ctx.now, turnaroundMinutes);
  const moved: string[] = [];
  for (const r of rows) {
    if (r.busyUntil.getTime() === r.endsAt.getTime() + turnaroundMinutes * MINUTE_MS) continue;
    await moveTripBoatBusy(ctx, { tripBoatId: r.tripBoatId });
    moved.push(r.tripBoatId);
  }
  return moved;
}

/** Moves the guest prices that follow the net to the new markup. */
async function repriceFromNet(
  ctx: Ctx,
  boat: LockedBoat,
  markupPercent: number,
  userId: string | null
): Promise<void> {
  const policy = await getPolicy(ctx.tx);
  const rates = await getRates(ctx.tx, boat.id, { includeInactive: true });
  let moved = 0;
  const next = rates.map((r) => {
    const fromNet = r.guestPriceSetByStaff
      ? null
      : priceFromNet(r.ownerNetCents, markupPercent, policy.priceRoundingCents);
    if (fromNet !== null && fromNet !== r.guestPriceCents) moved += 1;
    return {
      id: r.id,
      boatId: boat.id,
      unit: r.unit,
      quantity: r.quantity,
      guestPriceCents: fromNet ?? r.guestPriceCents,
    };
  });
  if (moved === 0) return;
  const { before, after } = await replaceRates(ctx.tx, boat.id, next, userId);
  await logEvent(ctx, {
    boatId: boat.id,
    type: EVENT_TYPES.BOAT_RATES_CHANGED,
    summary: `Guest prices on ${boat.name} moved with the markup (${markupPercent}%)`,
    before,
    after,
  });
}
