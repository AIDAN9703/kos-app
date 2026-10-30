"use client";

import { useQueryStates } from "nuqs";
import { BadgeCheck, CircleDollarSign, MapPin, UserRound } from "lucide-react";
import { OWNER_APPROVAL_CHOICES } from "@/features/boats/domain/owner-approval";
import type { RegionChoice } from "@/features/settings/settings.types";
import {
  FilterChips,
  FilterField,
  FilterPopover,
  FilterSearch,
  FilterSelect,
  SegmentedPills,
  type FilterChipItem,
} from "@/shared/admin/filters";
import { ListTitle } from "@/shared/admin/components/glass";
import type { OwnerApproval, RegionId } from "@/shared/domain/values";
import { boatSearchParams } from "../searchParams";

/** Live on the site or hidden. */
type BoatView = "all" | "live" | "hidden";

const VIEWS: { value: BoatView; label: string }[] = [
  { value: "all", label: "All" },
  { value: "live", label: "Live" },
  { value: "hidden", label: "Hidden" },
];

const APPROVAL_LABELS = Object.fromEntries(
  OWNER_APPROVAL_CHOICES.map((c) => [c.value, c.label])
) as Record<OwnerApproval, string>;

/**
 * The Boats toolbar (PORTALS 9.8): the title with a round gold + (New boat),
 * the search, Live or Hidden, and in Filters the region, the owner (KOS
 * fleet first), Ask or Pre-approved, and boats with no rate.
 */
export function AdminBoatFilter({
  owners,
  regions,
}: {
  owners: { id: string; name: string; isHouse: boolean }[];
  regions: RegionChoice[];
}) {
  const [filters, setFilters] = useQueryStates(boatSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const update = (updates: Partial<typeof filters>) => setFilters({ ...updates, page: 1 });

  const view: BoatView =
    filters.active === true ? "live" : filters.active === false ? "hidden" : "all";
  const regionLabel = (id: RegionId) => regions.find((r) => r.id === id)?.name ?? id;
  const ownerLabel = (id: string) => owners.find((o) => o.id === id)?.name ?? "That owner";

  const chips: FilterChipItem[] = [];
  if (filters.region)
    chips.push({
      key: "region",
      label: regionLabel(filters.region),
      onRemove: () => update({ region: null }),
    });
  if (filters.owner)
    chips.push({
      key: "owner",
      label: ownerLabel(filters.owner),
      onRemove: () => update({ owner: null }),
    });
  if (filters.approval)
    chips.push({
      key: "approval",
      label: APPROVAL_LABELS[filters.approval],
      onRemove: () => update({ approval: null }),
    });
  if (filters.noRate)
    chips.push({ key: "noRate", label: "No rate", onRemove: () => update({ noRate: null }) });

  const clearAll = () =>
    update({ search: "", region: null, owner: null, approval: null, noRate: null });

  return (
    <div className="flex flex-col gap-3 pb-5">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* The + opens the sheet over the list, keeping the filters. */}
        <ListTitle
          title="Boats"
          add={{
            label: "New boat",
            onClick: () => void setFilters({ new: 1 }, { shallow: true }),
          }}
        />
        <div className="flex min-w-[180px] max-w-md flex-[1_1_180px]">
          <FilterSearch
            value={filters.search}
            onChange={(v) => update({ search: v })}
            // Short enough to show whole beside the title on a phone; it also finds make, model and marina.
            placeholder="Search boats"
          />
        </div>
        <SegmentedPills
          label="Show"
          options={VIEWS}
          value={view}
          onChange={(next) =>
            update({ active: next === "live" ? true : next === "hidden" ? false : null })
          }
        />
        <FilterPopover activeCount={chips.length} onClearAll={clearAll}>
          <FilterField icon={MapPin} label="Region">
            <FilterSelect
              value={filters.region ?? null}
              onChange={(v) => update({ region: v })}
              options={regions.map((r) => r.id)}
              placeholder="Region"
              allLabel="Every region"
              width="w-full"
              renderLabel={regionLabel}
            />
          </FilterField>
          <FilterField icon={UserRound} label="Owner">
            <FilterSelect
              value={filters.owner ?? null}
              onChange={(v) => update({ owner: v })}
              options={owners.map((o) => o.id)}
              placeholder="Owner"
              allLabel="Every owner"
              width="w-full"
              renderLabel={ownerLabel}
            />
          </FilterField>
          <FilterField icon={BadgeCheck} label="Owner approval">
            <FilterSelect
              value={filters.approval ?? null}
              onChange={(v) => update({ approval: v })}
              options={OWNER_APPROVAL_CHOICES.map((c) => c.value)}
              placeholder="Owner approval"
              allLabel="Either"
              width="w-full"
              renderLabel={(v) => APPROVAL_LABELS[v]}
            />
          </FilterField>
          <FilterField icon={CircleDollarSign} label="Rates">
            <FilterSelect
              value={filters.noRate ? "none" : null}
              onChange={(v) => update({ noRate: v === "none" ? true : null })}
              options={["none"]}
              placeholder="Rates"
              allLabel="Any"
              width="w-full"
              renderLabel={() => "No rate"}
            />
          </FilterField>
        </FilterPopover>
      </div>
      <FilterChips chips={chips} onClearAll={clearAll} />
    </div>
  );
}
