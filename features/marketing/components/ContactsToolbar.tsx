"use client";

import { useQueryStates } from "nuqs";
import { List } from "lucide-react";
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
import { listLabel } from "@/features/marketing/domain/lists";
import { contactSearchParams, type CONTACT_FILTERS } from "@/features/marketing/searchParams";

const FILTERS: { value: (typeof CONTACT_FILTERS)[number] | null; label: string }[] = [
  { value: null, label: "All" },
  { value: "subscribed", label: "Subscribed" },
  { value: "unsubscribed", label: "Unsubscribed" },
  { value: "pending", label: "Waiting to sync" },
];

/** Search, which contacts, and which list (customer.source) under Filters. */
export function ContactsToolbar({ lists }: { lists: string[] }) {
  const [filters, setFilters] = useQueryStates(contactSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const clearList = () => setFilters({ source: null, page: 1 });

  const chips: FilterChipItem[] = filters.source
    ? [{ key: "source", label: `List: ${listLabel(filters.source)}`, onRemove: clearList }]
    : [];

  return (
    <div className="space-y-3 pb-4">
      <AdminToolbar className="gap-3">
        {/* On a phone the search keeps a usable width and the rest drops to the next line. */}
        <div className="flex min-w-[180px] max-w-md flex-[1_1_180px]">
          <FilterSearch
            value={filters.search}
            onChange={(search) => setFilters({ search, page: 1 })}
            placeholder="Search by email or name…"
          />
        </div>
        <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
          <SegmentedPills
            label="Show"
            options={FILTERS}
            value={filters.filter}
            onChange={(filter) => setFilters({ filter, page: 1 })}
          />
        </div>
        <FilterPopover activeCount={filters.source ? 1 : 0} onClearAll={clearList}>
          <FilterField icon={List} label="List">
            <FilterSelect
              value={filters.source}
              onChange={(source) => setFilters({ source, page: 1 })}
              options={lists}
              placeholder="List"
              allLabel="Every list"
              width="w-full"
              renderLabel={listLabel}
            />
          </FilterField>
        </FilterPopover>
      </AdminToolbar>

      <FilterChips chips={chips} onClearAll={clearList} />
    </div>
  );
}
