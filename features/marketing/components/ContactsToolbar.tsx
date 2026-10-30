"use client";

import type { ReactNode } from "react";
import { useQueryStates } from "nuqs";
import { List } from "lucide-react";
import {
  AdminToolbar,
  FilterChips,
  FilterField,
  FilterPopover,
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

/**
 * Which contacts, which list (customer.source) under Filters, and the list's
 * `actions` (Import CSV, Sync), on one row. The search is the People
 * toolbar's, on the same ?search=.
 */
export function ContactsToolbar({ lists, actions }: { lists: string[]; actions?: ReactNode }) {
  const [filters, setFilters] = useQueryStates(contactSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const clearList = () => setFilters({ source: null, page: 1 });

  const chips: FilterChipItem[] = filters.source
    ? [{ key: "source", label: `List: ${listLabel(filters.source)}`, onRemove: clearList }]
    : [];

  return (
    <div className="space-y-3 pb-5">
      <AdminToolbar className="gap-3" trailing={actions}>
        <SegmentedPills
          label="Show"
          options={FILTERS}
          value={filters.filter}
          onChange={(filter) => setFilters({ filter, page: 1 })}
        />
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
