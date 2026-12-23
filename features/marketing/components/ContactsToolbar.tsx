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
import type { ContactSummary } from "@/features/marketing/marketing.types";
import { contactSearchParams, type CONTACT_FILTERS } from "@/features/marketing/searchParams";
import { MailingListMenu } from "./MailingListMenu";
import { listOptionLabel } from "./screen-words";

type Show = (typeof CONTACT_FILTERS)[number] | null;

/**
 * Marketing > Mailing list's toolbar, on one row: the search (name or
 * email); everyone, who's on it or who opted out, each with how many; which
 * list (customer.source) under Filters; and the ⋯ at the end (download,
 * check unsubscribes). The counts are the picked list's, and leave with a
 * search, which they don't count. An old link's "Waiting to sync" view has
 * no pill: it shows as a chip to take off.
 */
export function ContactsToolbar({
  summary,
}: {
  summary: Pick<ContactSummary, "subscribed" | "unsubscribed" | "allLists">;
}) {
  const [filters, setFilters] = useQueryStates(contactSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const clearList = () => setFilters({ source: null, page: 1 });

  const lists = new Map(summary.allLists.map((l) => [l.source, l]));
  const counted = filters.search
    ? null
    : filters.source
      ? (lists.get(filters.source) ?? { subscribed: 0, unsubscribed: 0 })
      : summary;
  const everyone = counted ? counted.subscribed + counted.unsubscribed : undefined;
  const pills: { value: Show; label: string; count?: number }[] = [
    { value: null, label: "All", count: everyone },
    { value: "subscribed", label: "Subscribed", count: counted?.subscribed },
    { value: "unsubscribed", label: "Unsubscribed", count: counted?.unsubscribed },
  ];

  const chips: FilterChipItem[] = [];
  if (filters.source) {
    chips.push({ key: "source", label: `List: ${listLabel(filters.source)}`, onRemove: clearList });
  }
  if (filters.filter === "pending") {
    chips.push({
      key: "pending",
      label: "Waiting to sync",
      onRemove: () => setFilters({ filter: null, page: 1 }),
    });
  }

  return (
    <div className="space-y-3 pb-5">
      <AdminToolbar className="gap-3" trailing={<MailingListMenu />}>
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
          options={pills}
          value={filters.filter}
          onChange={(filter) => setFilters({ filter, page: 1 })}
        />
        <FilterPopover activeCount={filters.source ? 1 : 0} onClearAll={clearList}>
          <FilterField icon={List} label="List">
            <FilterSelect
              value={filters.source}
              onChange={(source) => setFilters({ source, page: 1 })}
              options={summary.allLists.map((l) => l.source)}
              placeholder="List"
              allLabel="Every list"
              renderLabel={(source) => {
                const list = lists.get(source);
                return list ? listOptionLabel(list) : listLabel(source);
              }}
            />
          </FilterField>
        </FilterPopover>
      </AdminToolbar>

      <FilterChips
        chips={chips}
        onClearAll={() =>
          setFilters({
            source: null,
            filter: filters.filter === "pending" ? null : filters.filter,
            page: 1,
          })
        }
      />
    </div>
  );
}
