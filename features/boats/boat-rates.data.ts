import "server-only";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { getBoatCalendarFacts } from "@/features/availability/queries/busy-time.reads";
import * as availabilityUseCases from "@/features/availability/use-cases";
import type { BoatRatesEditorVM, BoatsChangeResult } from "@/features/boats/boat-rates.types";
import {
  bookingSettingsPatchSchema,
  putBoatsLiveSchema,
  saveBoatBookingSettingsSchema,
  saveBoatRatesSchema,
  setBoatsRegionSchema,
} from "@/features/boats/boat-rates.validation";
import { rateFor, touchesRateSettings } from "@/features/boats/domain/boat-money";
import { type BoatState, getBoatStates, getRates } from "@/features/boats/queries/boat-rates.reads";
import type { BoatBookingPatch } from "@/features/boats/queries/boat-rates.writes";
import * as boatUseCases from "@/features/boats/use-cases";
import { getRegionTimezone } from "@/features/settings/queries/regions.reads";
import { assertRegionTakesNew } from "@/features/settings/use-cases/region-guard";
import { getBoatRuleFacts } from "@/features/trips/queries/trip-boats.reads";
import { endOfLocalDay } from "@/shared/domain/local-time";
import { staffActor } from "@/shared/lib/auth/actor";
import { EDIT_MARGIN, EDIT_RATES, SEE_ECONOMICS } from "@/shared/lib/auth/money-access";
import { AccessDenied, InvalidFields, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";

/**
 * A boat's rates and booking settings (admins, boat:edit). Rates: the owner's
 * net and the guest price, which follows the net unless staff set it (rules
 * 3.2, 3.4). Settings: region, markup, cleaning fee, hours, notice,
 * turnaround, insurance, Instant Book, live. The owner's nets and the markup
 * are blank without trip:view-economics; the rates, the markup and the
 * cleaning fee change only with boat:edit-rates (the use cases check again).
 */

/** Said when someone without boat:edit-rates tries to change what sets the margin. */
const RATES_ARE_ADMINS = "Only an admin can change a boat's rates, margin or cleaning fee.";

/** The rates editor: the rates, and what a guest price from the net is worked out with. */
export async function getBoatRatesEditor(boatId: string): Promise<BoatRatesEditorVM> {
  const me = await assertCan({ boat: ["edit"] });
  if (!isUuid(boatId)) throw new AccessDenied("That boat doesn't exist.", 404);
  const facts = (await getBoatRuleFacts(db, [boatId])).get(boatId);
  if (!facts) throw new AccessDenied("That boat doesn't exist.", 404);
  const [rates, policy] = [
    await getRates(db, boatId, { includeInactive: true }),
    await getPolicy(db),
  ];
  const economics = can(me, SEE_ECONOMICS);
  return {
    boatId,
    rates: rates.map((r) => rateFor(r, economics)),
    markupPercent: economics ? facts.markupPercent : null,
    ownerIsHouse: facts.ownerIsHouse,
    cleaningFeeCents: facts.cleaningFeeCents,
    priceRoundingCents: policy.priceRoundingCents,
    serviceFeeBps: policy.serviceFeeBps,
    economics,
    // The editor saves every net at once, so it opens only for someone who sees them.
    canEditRates: can(me, EDIT_MARGIN),
  };
}

/**
 * The boat's whole set of rates, in the editor's order. A guest price left
 * null follows the owner's net; rates left out are deleted, or turned off
 * when a trip was priced from them. boat:edit-rates, and seeing the nets it
 * saves (EDIT_MARGIN).
 */
export async function saveBoatRates(raw: unknown): Promise<void> {
  const input = parseOrThrow(saveBoatRatesSchema, raw);
  const user = await assertCan({ boat: ["edit"] });
  if (!can(user, EDIT_MARGIN)) throw new AccessDenied(RATES_ARE_ADMINS);
  await runUseCase(
    boatUseCases.setBoatRates,
    {
      boatId: input.boatId,
      rates: input.rates.map((r) => ({
        id: r.id,
        unit: r.unit,
        quantity: r.quantity,
        ownerNetCents: r.ownerNetCents,
        guestPriceCents: r.guestPriceCents,
        label: r.label,
        isActive: r.isActive,
      })),
    },
    staffActor(user)
  );
}

/**
 * The booking settings that change (a field left out keeps its value). A
 * new turnaround re-pads the boat's trips and blocks in the same step; one
 * that no longer fits refuses the save (SlotTakenError). A new region takes
 * the boat's open trips with it, or is refused with what to sort out first.
 * Turning a boat on needs a region and somewhere it leaves from, and approves
 * a listing its owner made. The markup and the cleaning fee change only with
 * boat:edit-rates.
 */
export async function saveBoatBookingSettings(raw: unknown): Promise<void> {
  const { boatId, patch: rawPatch } = parseOrThrow(saveBoatBookingSettingsSchema, raw);
  // The patch on its own, so its field errors are keyed "markupPercent", not "patch".
  const input = parseOrThrow(bookingSettingsPatchSchema, rawPatch);
  const user = await assertCan({ boat: ["edit"] });
  if (touchesRateSettings(input) && !can(user, EDIT_RATES)) {
    throw new AccessDenied(RATES_ARE_ADMINS);
  }
  const { insuranceExpiry, ...rest } = input;
  const patch: BoatBookingPatch = { ...rest };
  if (insuranceExpiry !== undefined) {
    patch.insuranceExpiry =
      insuranceExpiry === null
        ? null
        : endOfLocalDay(insuranceExpiry, await boatTimezone(boatId, input.regionId));
  }
  await runUseCase(
    availabilityUseCases.updateBoatBookingSettingsWithBlocks,
    { boatId, patch },
    staffActor(user)
  );
}

/**
 * Moves boats to a region from the Boats list: each one as its own Region row
 * would (updateBoatBookingSettings), in its own transaction, so one that can't
 * move yet is named with why and the rest still go. A region that takes no
 * boats refuses them all. Boats already there are left alone.
 */
export async function setBoatsRegion(raw: unknown): Promise<BoatsChangeResult> {
  const { boatIds, regionId } = parseOrThrow(setBoatsRegionSchema, raw);
  const user = await assertCan({ boat: ["edit"] });
  await assertRegionTakesNew(db, regionId, "boats", "staff");
  return changeEach(boatIds, { regionId }, user, (boat) => boat.regionId === regionId);
}

/**
 * Puts boats on the site from the Boats list, each with its page's own checks
 * (a region that takes boats, somewhere it leaves from). Three more stay for
 * the boat's page, which shows what's missing: an owner's new listing, looked
 * over there first, one its owner took (or may have taken) off the
 * site, and a boat with no rate.
 */
export async function putBoatsLive(raw: unknown): Promise<BoatsChangeResult> {
  const { boatIds } = parseOrThrow(putBoatsLiveSchema, raw);
  const user = await assertCan({ boat: ["edit"] });
  return changeEach(
    boatIds,
    { active: true },
    user,
    (boat) => boat.active,
    (boat) => {
      if (boat.awaitingSetup) return "Its owner listed it. Look it over on its page first.";
      if (boat.hiddenBy === "OWNER") {
        return "Its owner took it off the site. Check with them, then put it live from its page.";
      }
      if (boat.hiddenBy === "UNKNOWN") {
        return "Its owner may have taken it off the site. Check with them, then put it live from its page.";
      }
      return boat.hasRate ? null : "It has no rate. Add one, or put it live from its page.";
    }
  );
}

/** The same patch for each boat, one transaction a boat: one that's refused is named with why. */
async function changeEach(
  boatIds: readonly string[],
  patch: BoatBookingPatch,
  user: Parameters<typeof staffActor>[0],
  already: (boat: BoatState) => boolean,
  refusal: (boat: BoatState) => string | null = () => null
): Promise<BoatsChangeResult> {
  const boats = await getBoatStates(db, boatIds);
  const result: BoatsChangeResult = { changed: 0, failed: [] };
  for (const boatId of new Set(boatIds)) {
    const boat = boats.get(boatId);
    if (boat && already(boat)) continue;
    try {
      const refused = boat && refusal(boat);
      if (refused) throw new UserFacingError(refused, 409);
      await runUseCase(
        availabilityUseCases.updateBoatBookingSettingsWithBlocks,
        { boatId, patch },
        staffActor(user)
      );
      result.changed += 1;
    } catch (error) {
      result.failed.push({ boatId, name: boat?.name ?? "Deleted boat", error: whyNot(error) });
    }
  }
  return result;
}

/** One boat's refusal in words. Anything unexpected is logged, and the other boats still change. */
function whyNot(error: unknown): string {
  if (error instanceof InvalidFields) {
    return Object.values(error.fieldErrors).flat()[0] ?? error.message;
  }
  if (error instanceof UserFacingError) return error.message;
  console.error("[boats-bulk]", error);
  return "Couldn't change this boat. Try again.";
}

/** The time zone the boat's dates are read on: the region being set, else its own. */
async function boatTimezone(
  boatId: string,
  regionId: BoatBookingPatch["regionId"]
): Promise<string> {
  // No zone when there's no such region: the save refuses it (assertRegionTakesNew).
  const fromPatch = regionId ? await getRegionTimezone(db, regionId) : null;
  if (fromPatch) return fromPatch;
  const facts = await getBoatCalendarFacts(db, boatId);
  if (!facts) throw new AccessDenied("That boat doesn't exist.", 404);
  return facts.timezone;
}
