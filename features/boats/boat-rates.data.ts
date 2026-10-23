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
import { getRates, type BoatRate } from "@/features/boats/queries/boat-rates.reads";
import type { BoatBookingPatch } from "@/features/boats/queries/boat-rates.writes";
import * as boatUseCases from "@/features/boats/use-cases";
import { getBoatRuleFacts } from "@/features/trips/queries/trip-boats.reads";
import { addDays, startOfLocalDay, type LocalDate } from "@/shared/domain/local-time";
import { staffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";

/**
 * A boat's rates and booking settings (admins, boat:edit). Rates: the owner's
 * net and the guest price, which follows the net unless staff set it (rules
 * 3.2, 3.4). Settings: region, markup, cleaning fee, hours, notice,
 * turnaround, insurance, Instant Book, live.
 */

/** Every rate of the boat, turned-off ones included (the editor shows them to edit). */
export async function getBoatRates(boatId: string): Promise<BoatRate[]> {
  await assertCan({ boat: ["edit"] });
  if (!isUuid(boatId)) return [];
  return getRates(db, boatId, { includeInactive: true });
}

/** The rates editor: the rates, and what a guest price from the net is worked out with. */
export async function getBoatRatesEditor(boatId: string): Promise<BoatRatesEditorVM> {
  await assertCan({ boat: ["edit"] });
  if (!isUuid(boatId)) throw new AccessDenied("That boat doesn't exist.", 404);
  const facts = (await getBoatRuleFacts(db, [boatId])).get(boatId);
  if (!facts) throw new AccessDenied("That boat doesn't exist.", 404);
  const [rates, policy] = [
    await getRates(db, boatId, { includeInactive: true }),
    await getPolicy(db),
  ];
  return {
    boatId,
    rates,
    markupPercent: facts.markupPercent,
    ownerIsHouse: facts.ownerIsHouse,
    cleaningFeeCents: facts.cleaningFeeCents,
    priceRoundingCents: policy.priceRoundingCents,
    serviceFeeBps: policy.serviceFeeBps,
  };
}

/**
 * The boat's whole set of rates, in the editor's order. A guest price left
 * null follows the owner's net; rates left out are deleted, or turned off
 * when a trip was priced from them.
 */
export async function saveBoatRates(raw: unknown): Promise<void> {
  const input = parseOrThrow(saveBoatRatesSchema, raw);
  const user = await assertCan({ boat: ["edit"] });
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
 * needs a region, and approves a listing its owner made.
 */
export async function saveBoatBookingSettings(raw: unknown): Promise<void> {
  const { boatId, patch: rawPatch } = parseOrThrow(saveBoatBookingSettingsSchema, raw);
  // The patch on its own, so its field errors are keyed "markupPercent", not "patch".
  const input = parseOrThrow(bookingSettingsPatchSchema, rawPatch);
  const user = await assertCan({ boat: ["edit"] });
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
async function boatTimezone(boatId: string, regionId: BoatBookingPatch["regionId"]): Promise<string> {
  const fromPatch = regionTimezone(regionId ?? null);
  if (fromPatch) return fromPatch;
  const facts = await getBoatCalendarFacts(db, boatId);
  if (!facts) throw new AccessDenied("That boat doesn't exist.", 404);
  return facts.timezone;
}

/** The last second of the day on that clock: insurance that ends "on" a date covers it. */
function endOfLocalDay(day: LocalDate, timezone: string): Date {
  return new Date(startOfLocalDay(addDays(day, 1), timezone).getTime() - 1000);
}
