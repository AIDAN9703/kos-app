import "server-only";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { getBoatCalendarFacts } from "@/features/availability/queries/busy-time.reads";
import * as availabilityUseCases from "@/features/availability/use-cases";
import { regionTimezone } from "@/features/boats/boat-presentation";
import type { BoatRatesEditorVM } from "@/features/boats/boat-rates.types";
import {
  bookingSettingsPatchSchema,
  saveBoatBookingSettingsSchema,
  saveBoatRatesSchema,
} from "@/features/boats/boat-rates.validation";
import { rateFor, touchesRateSettings } from "@/features/boats/domain/boat-money";
import { getRates } from "@/features/boats/queries/boat-rates.reads";
import type { BoatBookingPatch } from "@/features/boats/queries/boat-rates.writes";
import * as boatUseCases from "@/features/boats/use-cases";
import { getBoatRuleFacts } from "@/features/trips/queries/trip-boats.reads";
import { endOfLocalDay } from "@/shared/domain/local-time";
import { staffActor } from "@/shared/lib/auth/actor";
import { EDIT_MARGIN, EDIT_RATES, SEE_ECONOMICS } from "@/shared/lib/auth/money-access";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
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
 * that no longer fits refuses the save (SlotTakenError). Turning a boat on
 * needs a region, and approves a listing its owner made. The markup and the
 * cleaning fee change only with boat:edit-rates.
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

/** The time zone the boat's dates are read on: the region being set, else its own. */
async function boatTimezone(
  boatId: string,
  regionId: BoatBookingPatch["regionId"]
): Promise<string> {
  const fromPatch = regionTimezone(regionId ?? null);
  if (fromPatch) return fromPatch;
  const facts = await getBoatCalendarFacts(db, boatId);
  if (!facts) throw new AccessDenied("That boat doesn't exist.", 404);
  return facts.timezone;
}
