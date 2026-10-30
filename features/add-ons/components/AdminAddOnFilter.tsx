"use client";

import { useMemo } from "react";
import { useQueryStates } from "nuqs";
import { Tag } from "lucide-react";

import { addOnCategoryEnum } from "@/database/schema";
import { addOnSearchParams } from "@/features/add-ons/searchParams";
import {
  AdminToolbar,
  FilterChips,
  FilterField,
  FilterPopover,
  FilterSearch,
  FilterSelect,
  SegmentedPills,
  type FilterChipItem,
} from "@/shared/admin/filters";
import { addOnCategoryLabel } from "@/features/add-ons/add-on.constants";
import type { AddOnCategory } from "@/features/add-ons/add-on.types";

type StatusView = "all" | "active" | "inactive";

const VIEWS: { value: StatusView; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

/**
 * Add-ons toolbar: search, which add-ons to show and the category filter.
 * New add-on isn't here: like every Settings tab's "New …", it sits at the
 * end of the tabs' row (NewAddOnButton, SettingsTabs' `action`).
 */
export function AdminAddOnFilter() {
  const [filters, setFilters] = useQueryStates(addOnSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });

  const update = (updates: Partial<typeof filters>) => setFilters({ ...updates, page: 1 });
  const view: StatusView =
    filters.active === true ? "active" : filters.active === false ? "inactive" : "all";

  const activeCount = useMemo(() => (filters.category ? 1 : 0), [filters.category]);
  const clearAll = () => setFilters({ search: "", category: null, page: 1 });

  const chips: FilterChipItem[] = [];
  if (filters.category) {
    chips.push({
      key: "category",
      label: `Category: ${addOnCategoryLabel(filters.category as AddOnCategory)}`,
      onRemove: () => update({ category: null }),
    });
  }

  return (
    <div className="flex flex-col gap-3 pb-5">
      <AdminToolbar className="gap-2.5">
        {/* On a phone the search keeps a usable width and the pills drop to the next line. */}
        <div className="flex min-w-[180px] max-w-md flex-[1_1_180px]">
          <FilterSearch
            value={filters.search}
            onChange={(v) => update({ search: v })}
            placeholder="Search add-ons"
          />
        </div>
        <SegmentedPills
          label="Show"
          options={VIEWS}
          value={view}
          onChange={(next) =>
            update({ active: next === "active" ? true : next === "inactive" ? false : null })
          }
        />
        <FilterPopover activeCount={activeCount} onClearAll={clearAll}>
          <FilterField icon={Tag} label="Category">
            <FilterSelect<AddOnCategory>
              value={(filters.category as AddOnCategory) ?? null}
              onChange={(v) => update({ category: v })}
              options={addOnCategoryEnum.enumValues as readonly AddOnCategory[]}
              placeholder="Category"
              allLabel="Any category"
              width="w-full"
              renderLabel={addOnCategoryLabel}
            />
          </FilterField>
        </FilterPopover>
      </AdminToolbar>

      <FilterChips chips={chips} onClearAll={clearAll} />
    </div>
  );
}
