"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Input } from "@/shared/components/ui/input";
import { Switch } from "@/shared/components/ui/switch";
import { cn } from "@/shared/lib/utils/general-utils";
import { guestPriceFromNet } from "@/shared/money";
import {
  CAPTAIN_ARRANGEMENTS,
  TRIP_LENGTHS,
  listingStepHref,
  stepAfter,
} from "../../listing.constants";
import type { ListingDraft, ListingPricing } from "../../listing.types";
import { ChoiceCard, fieldError } from "../fields";
import { StepFooter } from "../StepFooter";
import { useStepSave } from "../useStepSave";
import { usePreviewPatch } from "../preview/ListingPreview";

const usd = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);

/** What owners of comparable KOS boats earn per trip, in dollars (an estimate), per length we can compare. */
export type PriceHints = Partial<Record<number, { low: number; high: number }>>;

/**
 * The listed guest price for a net typed in dollars, by the server's own rule
 * (shared/money guestPriceFromNet at the policy's rounding). Null when it
 * isn't an amount yet.
 */
function listedPriceFor(dollars: string, pricing: ListingPricing): number | null {
  const n = Number(dollars);
  const cents = Math.round(n * 100);
  if (!Number.isFinite(n) || n <= 0 || !Number.isSafeInteger(cents)) return null;
  return guestPriceFromNet(cents, pricing.markupPercent, pricing.roundingCents) / 100;
}

/** The trips step for the boat's Owner. A Manager gets TripLengthsOnly: no money (rule 11.5). */
export function TripsForm({
  draft,
  pricing,
  advance,
  hints,
}: {
  draft: ListingDraft;
  pricing: ListingPricing;
  advance: boolean;
  hints: PriceHints;
}) {
  const { save, pending, fieldErrors, formError } = useStepSave(draft.id, "trips", advance);
  const markup = pricing.markupPercent;
  // What the owner earns per length; a rate without a net yet starts empty.
  const existing = new Map(draft.trips.map((t) => [t.hours, t.ownerRate]));
  const [prices, setPrices] = useState<Record<number, { on: boolean; price: string }>>(() =>
    Object.fromEntries(
      TRIP_LENGTHS.map((h) => [
        h,
        {
          on: existing.size ? existing.has(h) : h === 4 || h === 6 || h === 8,
          price: existing.get(h)?.toString() ?? "",
        },
      ])
    )
  );
  const [captain, setCaptain] = useState(draft.captainArrangement ?? "");
  const [fuelIncluded, setFuelIncluded] = useState(draft.fuelIncluded);

  const patch = usePreviewPatch();
  useEffect(() => {
    // The preview shows the price guests are listed at.
    const priced = TRIP_LENGTHS.flatMap((h) => {
      const price = prices[h].on ? listedPriceFor(prices[h].price, pricing) : null;
      return price === null ? [] : [{ hours: h, price }];
    });
    patch({
      fromPrice: priced.length ? priced.reduce((a, b) => (b.price < a.price ? b : a)) : null,
    });
  }, [prices, patch, pricing]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    save({
      trips: TRIP_LENGTHS.filter((h) => prices[h].on).map((h) => ({
        hours: h,
        rate: prices[h].price,
      })),
      captainArrangement: captain,
      fuelIncluded,
    });
  }

  const tripsError = fieldError(fieldErrors, "trips");

  return (
    <form onSubmit={handleSubmit} className="space-y-10" noValidate>
      <fieldset>
        <legend className="text-sm font-semibold text-slate-800">
          Trip lengths and what you earn
        </legend>
        <ul className="mt-3 divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
          {TRIP_LENGTHS.map((h) => {
            const row = prices[h];
            const listed = listedPriceFor(row.price, pricing);
            const hint = hints[h];
            return (
              <li key={h} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
                <label className="flex min-w-32 cursor-pointer items-center gap-3">
                  <Switch
                    checked={row.on}
                    onCheckedChange={(on) => setPrices((p) => ({ ...p, [h]: { ...p[h], on } }))}
                    aria-label={`Offer ${h}-hour trips`}
                  />
                  <span
                    className={cn(
                      "text-[15px] font-semibold",
                      row.on ? "text-primary" : "text-slate-400"
                    )}
                  >
                    {h} hours
                  </span>
                </label>
                {row.on ? (
                  <div className="ml-auto flex flex-col items-end gap-1">
                    <div className="relative w-36">
                      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-slate-400">
                        $
                      </span>
                      <Input
                        inputMode="numeric"
                        value={row.price}
                        onChange={(e) =>
                          setPrices((p) => ({
                            ...p,
                            [h]: { ...p[h], price: e.target.value.replace(/[^\d.]/g, "") },
                          }))
                        }
                        placeholder={hint ? String(hint.low) : "0"}
                        className="pl-7 text-right tabular-nums"
                        aria-label={`What you earn for ${h} hours`}
                      />
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {listed !== null
                        ? `Listed at ${usd(listed)} (plus the Service fee)`
                        : hint
                          ? `Similar boats earn ${usd(hint.low)}–${usd(hint.high)}`
                          : "What you earn"}
                    </span>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        <p
          className={cn(
            "mt-3 text-sm leading-6",
            tripsError ? "text-destructive" : "text-slate-500"
          )}
        >
          {tripsError ??
            `This is what KOS pays you for each trip. Guests see your rate plus KOS's ${markup}% markup and the Service fee, and the team confirms the prices before your boat goes live.`}
        </p>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-800">Who captains the boat?</legend>
        <div className="mt-3 grid gap-2.5">
          {CAPTAIN_ARRANGEMENTS.map((option) => (
            <ChoiceCard
              key={option.value}
              name="captain"
              title={option.label}
              detail={option.hint}
              selected={captain === option.value}
              onSelect={() => setCaptain(option.value)}
            />
          ))}
        </div>
        {fieldError(fieldErrors, "captainArrangement") ? (
          <p className="mt-2 text-sm text-destructive">Pick who captains the boat.</p>
        ) : null}
      </fieldset>

      <label className="flex cursor-pointer items-start justify-between gap-6 rounded-xl border border-gray-200 bg-white px-4 py-3.5">
        <span>
          <span className="block text-[15px] font-semibold text-primary">
            Fuel included in the price
          </span>
          <span className="mt-0.5 block text-sm leading-6 text-slate-500">
            Off means guests pay for fuel used after the trip.
          </span>
        </span>
        <Switch checked={fuelIncluded} onCheckedChange={setFuelIncluded} className="mt-1" />
      </label>

      <StepFooter
        backHref={listingStepHref(draft.id, "details")}
        pending={pending}
        label={advance ? "Save and continue" : "Save changes"}
        error={formError}
      />
    </form>
  );
}

/**
 * The trips step for a Manager: the trip lengths and terms the owner set,
 * with no money (rule 11.5). Only the boat's Owner changes them.
 */
export function TripLengthsOnly({ draft, advance }: { draft: ListingDraft; advance: boolean }) {
  const router = useRouter();
  const captain = CAPTAIN_ARRANGEMENTS.find((c) => c.value === draft.captainArrangement)?.label;
  return (
    <div className="space-y-6">
      <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
        {draft.trips.length > 0 ? (
          draft.trips.map((t) => (
            <li key={t.hours} className="px-4 py-3.5 text-[15px] font-semibold text-primary">
              {t.hours} hours
            </li>
          ))
        ) : (
          <li className="px-4 py-3.5 text-sm text-slate-500">No trip lengths set yet.</li>
        )}
      </ul>
      <p className="text-sm leading-6 text-slate-600">
        {captain ?? "Captain not chosen yet"}
        {draft.fuelIncluded ? " · fuel included" : ""}
      </p>
      <p className="text-sm leading-6 text-slate-500">
        Only the boat&apos;s owner sets the trips and what they earn.
      </p>
      <StepFooter
        backHref={listingStepHref(draft.id, "details")}
        label={advance ? "Continue" : "Back to the listing"}
        type="button"
        onClick={() =>
          router.push(listingStepHref(draft.id, advance ? stepAfter("trips") : "review"))
        }
      />
    </div>
  );
}
