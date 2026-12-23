"use client";

import type { ReactNode } from "react";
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
import type { MarketingList } from "@/features/marketing/marketing.types";
import { contactSearchParams, type CONTACT_FILTERS } from "@/features/marketing/searchParams";

const FILTERS: { value: (typeof CONTACT_FILTERS)[number] | null; label: string }[] = [
  { value: null, label: "All" },
  { value: "subscribed", label: "Subscribed" },
  { value: "unsubscribed", label: "Unsubscribed" },
  { value: "pending", label: "Waiting to sync" },
];

/**
 * Marketing > Mailing list's toolbar, on one row: the search (name or
 * email), which contacts, which list (customer.source) under Filters, each
 * with how many on it are subscribed ("Leads · 1,204 subscribed"), and the list's
 * `actions` (Import CSV, Sync, Check unsubscribes) at the end.
 */
export function ContactsToolbar({
  lists,
  actions,
}: {
  lists: Pick<MarketingList, "source" | "subscribed">[];
  actions?: ReactNode;
}) {
  const [filters, setFilters] = useQueryStates(contactSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const clearList = () => setFilters({ source: null, page: 1 });
  const subscribed = new Map(lists.map((l) => [l.source, l.subscribed]));
  const withCount = (source: string) => {
    const n = subscribed.get(source);
    return n === undefined
      ? listLabel(source)
      : `${listLabel(source)} · ${n.toLocaleString()} subscribed`;
  };

  const chips: FilterChipItem[] = filters.source
    ? [{ key: "source", label: `List: ${listLabel(filters.source)}`, onRemove: clearList }]
    : [];

  return (
    <div className="space-y-3 pb-5">
      <AdminToolbar className="gap-3" trailing={actions}>
        {/* On a phone the search keeps a usable width and the pills drop to the next line. */}
        <div className="flex min-w-[180px] max-w-md flex-[1_1_180px]">
          <FilterSearch
            value={filters.search}
            onChange={(search) => setFilters({ search, page: 1 })}
            placeholder="Search name or email"
          />
        </div>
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
              options={lists.map((l) => l.source)}
              placeholder="List"
              allLabel="Every list"
              renderLabel={withCount}
            />
          </FilterField>
        </FilterPopover>
      </AdminToolbar>

      <FilterChips chips={chips} onClearAll={clearList} />
    </div>
  );
}
