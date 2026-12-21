"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { ChevronLeft, ChevronRight, MapPin, UserRound, Users, X } from "lucide-react";
import {
  DateField,
  GuestsField,
  LengthField,
  StartField,
} from "@/features/availability/components/SlotFields";
import { CalendarLegend } from "@/features/availability/components/CalendarKey";
import { FreeBoats, type FreeBoatsState } from "@/features/availability/components/FreeBoats";
import {
  GRID_RANGE_LABELS,
  GRID_RANGES,
  gridTitle,
  shiftGrid,
} from "@/features/availability/domain/fleet-calendar";
import {
  DEFAULT_SLOT_LENGTH,
  DEFAULT_START_MINUTE,
  formatSlotLength,
  formatStartMinute,
  parseSlotLength,
  parseStartMinute,
} from "@/features/availability/domain/slot";
import {
  BOAT_SIZE_LABELS,
  BOAT_SIZES,
  type FleetCalendarVM,
  type FreeBoatsResult,
} from "@/features/availability/fleet.types";
import { pickableRegions, regionNameIn } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import {
  FilterChips,
  FilterField,
  FilterPopover,
  FilterSelect,
  SegmentedPills,
  type FilterChipItem,
} from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { newTripHref } from "../composer/composer-href";
import { calendarSearchParams } from "./calendar-search-params";
import { CalendarDayList } from "./CalendarDayList";
import { FleetGrid } from "./FleetGrid";

/** The guests field: typed text, sent to the URL a moment after typing stops. */
function useGuestsDraft(value: number | null, commit: (n: number) => void) {
  const [text, setText] = useState(String(value ?? 2));
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setText(String(value ?? 2));
  }
  useEffect(() => {
    const n = Number.parseInt(text, 10);
    if (!Number.isFinite(n) || n < 1 || n === (value ?? 2)) return;
    const t = setTimeout(() => commit(n), 400);
    return () => clearTimeout(t);
  }, [text, value, commit]);
  return [text, setText] as const;
}

/**
 * The Calendar (PORTALS 9.5): the title, the Find a free boat panel with its
 * answer, then the grid with its range, Filters (region, size, owner) and
 * key. Everything is in the URL; a change loads the page again, and what's
 * on screen dims meanwhile.
 */
export function CalendarView({
  vm,
  find,
  findError,
  regions,
}: {
  vm: FleetCalendarVM;
  find: FreeBoatsResult | null;
  findError: string | null;
  regions: RegionChoice[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [params, setParams] = useQueryStates(calendarSearchParams, {
    shallow: false,
    clearOnDefault: true,
    startTransition,
  });

  const findDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : null;
  const findOn = params.date !== null;
  const startMinute = parseStartMinute(params.at) ?? DEFAULT_START_MINUTE;
  const length = parseSlotLength(params.len) ?? DEFAULT_SLOT_LENGTH;
  const commitGuests = useCallback((n: number) => void setParams({ guests: n }), [setParams]);
  const [guests, setGuests] = useGuestsDraft(params.guests, commitGuests);

  const findState: FreeBoatsState = findError
    ? { status: "error", message: findError }
    : find
      ? pending
        ? { status: "loading", result: find }
        : { status: "ready", result: find }
      : { status: "idle" };

  const slot = find
    ? { startMinute: find.query.startMinute, length: find.query.length, guests: find.query.guests }
    : null;

  const ownerName = (id: string) => vm.owners.find((o) => o.id === id)?.name ?? "Owner";
  const chips: FilterChipItem[] = [];
  if (params.region) {
    chips.push({
      key: "region",
      label: `Region: ${regionNameIn(regions, params.region)}`,
      onRemove: () => void setParams({ region: null }),
    });
  }
  if (params.size) {
    chips.push({
      key: "size",
      label: `Size: ${BOAT_SIZE_LABELS[params.size]}`,
      onRemove: () => void setParams({ size: null }),
    });
  }
  if (params.owner && vm.owners.length > 0) {
    chips.push({
      key: "owner",
      label: `Owner: ${ownerName(params.owner)}`,
      onRemove: () => void setParams({ owner: null }),
    });
  }
  const clearFilters = () => void setParams({ region: null, size: null, owner: null });

  /** A Find date off the grid's days moves the grid to it. */
  const setDate = (date: string) =>
    void setParams({
      date,
      at: params.at ?? formatStartMinute(startMinute),
      len: params.len ?? formatSlotLength(length),
      guests: params.guests ?? (Number.parseInt(guests, 10) || 2),
      from: vm.days.includes(date) ? params.from : date,
    });

  // Without Find's answer the grid takes the rest of the screen and is the one thing that
  // scrolls. With it, the page scrolls (the answer comes first) and the grid keeps a screen's
  // height. Phones always scroll the page: the day list is the page.
  const fill = !findOn;

  return (
    <GlassPage fill={fill} className={fill ? "max-md:flex-none" : undefined}>
      <GlassHeader title="Calendar" />
      <div className={cn("flex flex-col gap-5", fill && "md:min-h-0 md:flex-1")}>
        <GlassPanel
          title="Find a free boat"
          aside={
            findOn ? (
              <Button
                type="button"
                variant="glass"
                size="pill-sm"
                onClick={() => void setParams({ date: null, at: null, len: null, guests: null })}
              >
                <X />
                Clear
              </Button>
            ) : null
          }
          className="shrink-0"
        >
          {/* Two columns even on a phone (Date beside Start), so Find doesn't fill the first screen. */}
          <div className="grid grid-cols-2 gap-4 lg:flex lg:flex-wrap lg:items-end">
            <DateField value={findDate} onChange={setDate} className="lg:w-52" />
            <StartField
              value={startMinute}
              onChange={(m) => void setParams({ at: formatStartMinute(m) })}
              className="lg:w-44"
            />
            <LengthField
              value={length}
              onChange={(l) => void setParams({ len: formatSlotLength(l) })}
              className="col-span-2 min-w-0 lg:col-span-1"
            />
            <GuestsField value={guests} onChange={setGuests} className="lg:w-48" />
          </div>
          {findState.status !== "idle" ? (
            <div className="border-t border-glass-border pt-5">
              <FreeBoats
                state={findState}
                onRetry={() => router.refresh()}
                layout="rows"
                limit={6}
                action={
                  vm.startsTrips
                    ? {
                        kind: "link",
                        label: "New trip",
                        href: (b) =>
                          newTripHref(
                            {
                              boatId: b.boatId,
                              startsAt: b.startsAt,
                              length: find?.query.length ?? length,
                              guests: find?.query.guests ?? null,
                            },
                            vm.tripsBase
                          ),
                      }
                    : { kind: "none" }
                }
                onTry={(m) => void setParams({ at: formatStartMinute(m) })}
              />
            </div>
          ) : null}
        </GlassPanel>

        {/* Edge to edge: the grid runs to the panel's sides under its own toolbar. */}
        <GlassPanel flush className={cn(fill && "md:min-h-0 md:flex-1")}>
          <div className="flex shrink-0 flex-col gap-4 px-5 pt-5 pb-4">
            {/* Today and the arrows by the range's name; the range and Filters on the right
                (on a phone, a row of their own). */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Button
                  type="button"
                  variant="glass"
                  size="pill"
                  onClick={() => void setParams({ from: null })}
                >
                  Today
                </Button>
                <Button
                  type="button"
                  variant="glass"
                  size="icon-round"
                  aria-label={`Previous ${GRID_RANGE_LABELS[vm.range].toLowerCase()}`}
                  onClick={() => void setParams({ from: shiftGrid(vm.from, vm.range, -1) })}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  type="button"
                  variant="glass"
                  size="icon-round"
                  aria-label={`Next ${GRID_RANGE_LABELS[vm.range].toLowerCase()}`}
                  onClick={() => void setParams({ from: shiftGrid(vm.from, vm.range, 1) })}
                >
                  <ChevronRight />
                </Button>
                <h2 className="ml-1 truncate text-[15px] font-semibold tracking-tight">
                  {gridTitle(vm.days, vm.range)}
                </h2>
              </div>
              <div className="flex min-w-0 items-center gap-2 max-sm:w-full">
                <SegmentedPills
                  label="Range"
                  value={vm.range}
                  onChange={(r) => void setParams({ range: r === "14" ? null : r })}
                  options={GRID_RANGES.map((r) => ({ value: r, label: GRID_RANGE_LABELS[r] }))}
                  // A phone shares the row with Filters.
                  fill
                  className="max-sm:min-w-0 max-sm:flex-1"
                />
                <FilterPopover activeCount={chips.length} onClearAll={clearFilters}>
                  <FilterField icon={MapPin} label="Region">
                    <FilterSelect
                      value={params.region}
                      onChange={(region) => void setParams({ region })}
                      options={pickableRegions(regions, params.region).map((r) => r.id)}
                      placeholder="All regions"
                      allLabel="All regions"
                      renderLabel={(r) => regionNameIn(regions, r)}
                    />
                  </FilterField>
                  <FilterField icon={Users} label="Size">
                    <FilterSelect
                      value={params.size}
                      onChange={(size) => void setParams({ size })}
                      options={BOAT_SIZES}
                      placeholder="Any size"
                      allLabel="Any size"
                      renderLabel={(s) => BOAT_SIZE_LABELS[s]}
                    />
                  </FilterField>
                  {/* No owners for an outside broker (PORTALS 5.1): no names, so no filter. */}
                  {vm.owners.length > 0 ? (
                    <FilterField icon={UserRound} label="Owner">
                      <FilterSelect
                        value={params.owner}
                        onChange={(owner) => void setParams({ owner })}
                        options={vm.owners.map((o) => o.id)}
                        placeholder="All owners"
                        allLabel="All owners"
                        renderLabel={ownerName}
                      />
                    </FilterField>
                  ) : null}
                </FilterPopover>
              </div>
            </div>
            <FilterChips chips={chips} onClearAll={clearFilters} />
          </div>

          {vm.rows.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyLine>No boats match these filters.</EmptyLine>
            </div>
          ) : (
            <>
              <div className={cn("hidden md:flex md:flex-col", fill && "md:min-h-0 md:flex-1")}>
                <FleetGrid vm={vm} slot={slot} dim={pending} fill={fill} />
              </div>
              <div className="px-5 pb-5 md:hidden">
                <CalendarDayList vm={vm} dim={pending} />
              </div>
              <div className="hidden shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-glass-border px-5 py-4 md:flex">
                <p className="text-xs text-muted-foreground">
                  {vm.startsTrips ? "Click a free day to start a trip there." : ""}
                  {vm.canBlock ? " Drag across a row to block days." : ""}
                </p>
                {/* The boat page's key too, so both calendars name things alike. */}
                <CalendarLegend othersBusy={vm.othersBusy} />
              </div>
            </>
          )}
        </GlassPanel>
      </div>
    </GlassPage>
  );
}
