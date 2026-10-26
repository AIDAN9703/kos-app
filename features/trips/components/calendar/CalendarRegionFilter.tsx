"use client";

import { useQueryStates } from "nuqs";
import { pickableRegions, regionNameIn } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { FilterSelect } from "@/shared/admin/filters";
import { calendarSearchParams } from "./calendar-search-params";

/**
 * The calendar's region filter (?region=): every region, or one active one
 * (an off region already in the URL stays shown). The month stays.
 */
export function CalendarRegionFilter({ regions }: { regions: RegionChoice[] }) {
  const [{ region }, setFilters] = useQueryStates(calendarSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  return (
    <FilterSelect
      value={region}
      onChange={(next) => void setFilters({ region: next })}
      options={pickableRegions(regions, region).map((r) => r.id)}
      placeholder="Every region"
      allLabel="Every region"
      width="w-44 rounded-full bg-glass-inset px-4"
      renderLabel={(r) => regionNameIn(regions, r)}
    />
  );
}
