"use client";

import { useState } from "react";
import * as SliderPrimitive from "@radix-ui/react-slider";
import { Minus, Plus } from "lucide-react";

import { useSearchURL } from "@/features/search/hooks/useSearchURL";
import { SEARCH_AMENITIES, searchAmenity } from "@/features/search/lib/amenities";
import type { CategoryOption } from "@/features/search/lib/categories";
import {
  LENGTH_PRESETS,
  PRICE_PRESETS,
  type RangePreset,
} from "@/features/search/lib/quick-filters";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { useIsMobile } from "@/shared/lib/hooks/use-mobile";
import { parseArrayParam, parseNumberParam } from "@/shared/lib/utils/search-params-utils";
import { cn } from "@/shared/lib/utils/general-utils";

// ============================================================================
// What the filters start from. A range at its full width, or a group of one,
// filters nothing and isn't written to the URL.
// ============================================================================

const PRICE_MAX = 20000;
const LENGTH_MAX = 100;
const YEAR_MIN = 1980;
const YEAR_MAX = new Date().getFullYear();
const GUESTS_MAX = 50;

type Range = [number, number];

interface Filters {
  price: Range;
  length: Range;
  year: Range;
  guests: number;
  categories: string[];
  amenities: string[];
}

const NO_FILTERS: Filters = {
  price: [0, PRICE_MAX],
  length: [0, LENGTH_MAX],
  year: [YEAR_MIN, YEAR_MAX],
  guests: 1,
  categories: [],
  amenities: [],
};

/** The filters the URL has on now. */
function filtersFrom(searchParams: URLSearchParams): Filters {
  const number = (key: string, fallback: number) =>
    parseNumberParam(searchParams.get(key)) ?? fallback;
  return {
    price: [number("minPrice", 0), number("maxPrice", PRICE_MAX)],
    length: [number("minLength", 0), number("maxLength", LENGTH_MAX)],
    year: [number("minYear", YEAR_MIN), number("maxYear", YEAR_MAX)],
    guests: number("passengers", 1),
    categories: parseArrayParam(searchParams.get("category")),
    // Only the amenities the search knows: an old link's others are dropped.
    amenities: parseArrayParam(searchParams.get("features")).filter((id) => searchAmenity(id)),
  };
}

/** The bar's ready-made ranges as this panel's chips: an open end is the slider's own. */
const chipsFor = (presets: readonly RangePreset[], full: Range) =>
  presets.map(({ label, min, max }) => ({
    label,
    range: [min ?? full[0], max ?? full[1]] as Range,
  }));

const isNarrowed = (range: Range, full: Range) => range[0] > full[0] || range[1] < full[1];

/** How many filters are on. */
function countOn(f: Filters): number {
  return [
    isNarrowed(f.price, NO_FILTERS.price),
    isNarrowed(f.length, NO_FILTERS.length),
    isNarrowed(f.year, NO_FILTERS.year),
    f.guests > 1,
    f.categories.length > 0,
    f.amenities.length > 0,
  ].filter(Boolean).length;
}

const money = (n: number) =>
  n >= PRICE_MAX ? `$${PRICE_MAX.toLocaleString()}+` : `$${n.toLocaleString()}`;

// ============================================================================
// The panel's own controls
// ============================================================================

/** A slider with two thumbs, for a range. */
function RangeSlider({
  value,
  onChange,
  min,
  max,
  step,
}: {
  value: Range;
  onChange: (range: Range) => void;
  min: number;
  max: number;
  step: number;
}) {
  return (
    <SliderPrimitive.Root
      value={value}
      onValueChange={(v) => onChange([v[0], v[1]])}
      min={min}
      max={max}
      step={step}
      minStepsBetweenThumbs={1}
      className="relative flex h-6 w-full touch-none items-center select-none"
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-secondary-hover">
        <SliderPrimitive.Range className="absolute h-full bg-primary" />
      </SliderPrimitive.Track>
      {value.map((_, i) => (
        <SliderPrimitive.Thumb
          key={i}
          aria-label={i === 0 ? "Minimum" : "Maximum"}
          className="block size-5 rounded-full border-2 border-primary bg-white shadow-md transition-transform hover:scale-110 focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none"
        />
      ))}
    </SliderPrimitive.Root>
  );
}

/** A number typed in, kept inside its range. */
function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  prefix,
  suffix,
  plusAtMax = false,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  prefix?: string;
  suffix?: string;
  /** Show the top of the range as "100+". */
  plusAtMax?: boolean;
}) {
  // What's being typed, while the field has focus; outside it, the value itself.
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (plusAtMax && value >= max ? `${value}+` : String(value));

  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</span>
      <span className="flex h-11 items-center rounded-xl border border-gray-200 bg-white px-3 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
        {prefix ? <span className="mr-1 text-sm text-muted-foreground">{prefix}</span> : null}
        <input
          type="text"
          inputMode="numeric"
          value={shown}
          onFocus={() => setDraft(String(value))}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, "");
            setDraft(digits);
            onChange(Math.min(max, Math.max(min, digits === "" ? min : parseInt(digits, 10))));
          }}
          onBlur={() => setDraft(null)}
          className="w-full bg-transparent text-sm font-medium text-foreground tabular-nums outline-none"
        />
        {suffix ? <span className="ml-1 text-sm text-muted-foreground">{suffix}</span> : null}
      </span>
    </label>
  );
}

/** A pill that's on or off: a boat type, an amenity, a ready-made range. */
function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant={on ? "default" : "secondary"}
      size="chip"
      aria-pressed={on}
      onClick={onClick}
      className="font-medium"
    >
      {children}
    </Button>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  /** The section's value in words, beside its title ("$1,000 to $5,000"). */
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-gray-100 py-6 first:border-t-0 first:pt-2">
      <header className="mb-4 flex items-baseline justify-between gap-4">
        <h3 className="text-base font-semibold text-foreground">{title}</h3>
        {hint ? <p className="text-sm text-muted-foreground tabular-nums">{hint}</p> : null}
      </header>
      {children}
    </section>
  );
}

/** A range: its two ends typed in, the slider, and a few ready-made ranges. */
function RangeSection({
  title,
  hint,
  value,
  onChange,
  full,
  step,
  labels = ["Min", "Max"],
  prefix,
  suffix,
  plusAtMax,
  presets = [],
}: {
  title: string;
  hint: string;
  value: Range;
  onChange: (range: Range) => void;
  full: Range;
  step: number;
  labels?: [string, string];
  prefix?: string;
  suffix?: string;
  plusAtMax?: boolean;
  presets?: { label: string; range: Range }[];
}) {
  return (
    <Section title={title} hint={hint}>
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label={labels[0]}
          value={value[0]}
          onChange={(n) => onChange([Math.min(n, value[1]), value[1]])}
          min={full[0]}
          max={full[1]}
          prefix={prefix}
          suffix={suffix}
        />
        <NumberField
          label={labels[1]}
          value={value[1]}
          onChange={(n) => onChange([value[0], Math.max(n, value[0])])}
          min={full[0]}
          max={full[1]}
          prefix={prefix}
          suffix={suffix}
          plusAtMax={plusAtMax}
        />
      </div>
      <div className="mt-5 px-1">
        <RangeSlider value={value} onChange={onChange} min={full[0]} max={full[1]} step={step} />
      </div>
      {presets.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {presets.map((preset) => (
            <Chip
              key={preset.label}
              on={value[0] === preset.range[0] && value[1] === preset.range[1]}
              onClick={() => onChange(preset.range)}
            >
              {preset.label}
            </Chip>
          ))}
        </div>
      ) : null}
    </Section>
  );
}

// ============================================================================
// The panel
// ============================================================================

interface FilterModalProps {
  /** The boat types that have live boats, with how many. */
  categories: CategoryOption[];
  isOpen: boolean;
  onClose: () => void;
}

/**
 * The search's filters: a centred dialog on a desktop, a sheet from the
 * bottom on a phone. Nothing changes the results until "Show boats": the
 * panel works on its own copy of the URL's filters, taken each time it opens.
 */
export default function FilterModal({ categories, isOpen, onClose }: FilterModalProps) {
  const isMobile = useIsMobile();
  const { searchParams, isPending, updateSearchParams } = useSearchURL();

  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));

  // Start from what's applied, each time the panel opens or the URL changes
  // under it. Done while rendering, not in an effect: React's way to adjust
  // state when its inputs change.
  const applied = isOpen ? searchParams.toString() : null;
  const [seen, setSeen] = useState<string | null>(null);
  if (applied !== seen) {
    setSeen(applied);
    if (applied !== null) setFilters(filtersFrom(searchParams));
  }

  const on = countOn(filters);
  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  function apply() {
    const { price, length, year, guests, categories: types, amenities } = filters;
    updateSearchParams({
      minPrice: price[0] > 0 ? price[0] : null,
      maxPrice: price[1] < PRICE_MAX ? price[1] : null,
      minLength: length[0] > 0 ? length[0] : null,
      maxLength: length[1] < LENGTH_MAX ? length[1] : null,
      minYear: year[0] > YEAR_MIN ? year[0] : null,
      maxYear: year[1] < YEAR_MAX ? year[1] : null,
      passengers: guests > 1 ? guests : null,
      category: types.length > 0 ? types.join(",") : null,
      features: amenities.length > 0 ? amenities.join(",") : null,
    });
    onClose();
  }

  const body = (
    <div className="px-5 sm:px-6">
      <RangeSection
        title="Starting price"
        hint={`${money(filters.price[0])} to ${money(filters.price[1])}`}
        value={filters.price}
        onChange={(price) => set({ price })}
        full={NO_FILTERS.price}
        step={250}
        prefix="$"
        plusAtMax
        presets={chipsFor(PRICE_PRESETS, NO_FILTERS.price)}
      />

      <RangeSection
        title="Boat length"
        hint={`${filters.length[0]} to ${filters.length[1] >= LENGTH_MAX ? `${LENGTH_MAX}+` : filters.length[1]} ft`}
        value={filters.length}
        onChange={(length) => set({ length })}
        full={NO_FILTERS.length}
        step={1}
        suffix="ft"
        plusAtMax
        presets={chipsFor(LENGTH_PRESETS, NO_FILTERS.length)}
      />

      <RangeSection
        title="Year built"
        hint={`${filters.year[0]} to ${filters.year[1]}`}
        value={filters.year}
        onChange={(year) => set({ year })}
        full={NO_FILTERS.year}
        step={1}
        labels={["From", "To"]}
      />

      <Section title="Guests" hint={filters.guests > 1 ? `${filters.guests} or more` : "Any"}>
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">How many people are coming</p>
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              size="icon-round"
              onClick={() => set({ guests: Math.max(1, filters.guests - 1) })}
              disabled={filters.guests <= 1}
              aria-label="Fewer guests"
            >
              <Minus aria-hidden />
            </Button>
            <span
              className="w-6 text-center text-base font-semibold tabular-nums"
              aria-live="polite"
            >
              {filters.guests}
            </span>
            <Button
              variant="secondary"
              size="icon-round"
              onClick={() => set({ guests: Math.min(GUESTS_MAX, filters.guests + 1) })}
              disabled={filters.guests >= GUESTS_MAX}
              aria-label="More guests"
            >
              <Plus aria-hidden />
            </Button>
          </div>
        </div>
      </Section>

      <Section title="Boat type">
        <div className="flex flex-wrap gap-2">
          {categories.map((option) => {
            const picked = filters.categories.includes(option.category);
            return (
              <Chip
                key={option.category}
                on={picked}
                onClick={() => set({ categories: toggle(filters.categories, option.category) })}
              >
                {option.label}
                <span
                  className={cn("tabular-nums", picked ? "text-white/70" : "text-muted-foreground")}
                >
                  {option.count}
                </span>
              </Chip>
            );
          })}
        </div>
      </Section>

      <Section title="Amenities">
        <div className="flex flex-wrap gap-2">
          {SEARCH_AMENITIES.map((amenity) => (
            <Chip
              key={amenity.id}
              on={filters.amenities.includes(amenity.id)}
              onClick={() => set({ amenities: toggle(filters.amenities, amenity.id) })}
            >
              {amenity.label}
            </Chip>
          ))}
        </div>
      </Section>
    </div>
  );

  // pr-12 leaves room for the dialog's own close button.
  const header = (
    <div className="border-b border-gray-100 px-5 py-4 pr-12 sm:px-6">
      <p className="text-lg font-semibold tracking-tight text-foreground">Filters</p>
    </div>
  );

  // The bottom padding keeps the buttons clear of a phone's home indicator.
  const footer = (
    <div className="flex items-center justify-between gap-3 border-t border-gray-100 bg-white px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
      <Button variant="link" onClick={() => setFilters(NO_FILTERS)} disabled={on === 0}>
        Clear all
      </Button>
      <Button size="lg" onClick={apply} disabled={isPending} className="rounded-full px-8">
        Show boats
      </Button>
    </div>
  );

  // Both shells are a fixed header, a scrolling body and a fixed footer. The
  // body needs min-h-0: without it a flex child won't shrink below its
  // content, and the panel grows past the screen instead of scrolling.
  if (isMobile) {
    return (
      <Drawer open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DrawerContent className="flex max-h-[92dvh] flex-col focus:outline-none">
          <DrawerTitle className="sr-only">Filters</DrawerTitle>
          <DrawerDescription className="sr-only">Narrow the boats shown</DrawerDescription>
          {header}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{body}</div>
          {footer}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[88vh] w-[min(96vw,640px)] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-[640px]">
        <DialogTitle className="sr-only">Filters</DialogTitle>
        <DialogDescription className="sr-only">Narrow the boats shown</DialogDescription>
        {header}
        <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
        {footer}
      </DialogContent>
    </Dialog>
  );
}
