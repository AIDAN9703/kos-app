"use client";

import { useQueryStates } from "nuqs";
import { FilterChips, FilterSearch, SegmentedPills } from "@/shared/admin/filters";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { listLabel } from "@/features/marketing/domain/lists";
import type { ContactSummary } from "@/features/marketing/marketing.types";
import { contactSearchParams, type CONTACT_FILTERS } from "@/features/marketing/searchParams";
import { MailingListMenu } from "./MailingListMenu";
import { listOptionLabel } from "./screen-words";

type Show = (typeof CONTACT_FILTERS)[number] | null;

/** The list picker's first option: a Select's value can't be empty. */
const ALL_LISTS = "all";

/**
 * Marketing > Mailing list's toolbar, on one row as the Directory's: the
 * search (name or email); everyone, who's on it, who opted out or who gets
 * marketing SMS, each with how many; which list (customer.source), the one
 * filter here, so it's picked right in the row; and the ⋯ at the end (export,
 * sync unsubscribes). The counts are the picked list's, and leave with a
 * search, which they don't count. An old link's "Pending sync" view has no
 * pill: it shows as a chip to take off.
 */
export function ContactsToolbar({
  summary,
}: {
  summary: Pick<ContactSummary, "subscribed" | "unsubscribed" | "sms" | "allLists">;
}) {
  const [filters, setFilters] = useQueryStates(contactSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const clearPending = () => setFilters({ filter: null, page: 1 });

  const counted = filters.search
    ? null
    : filters.source
      ? (summary.allLists.find((l) => l.source === filters.source) ?? {
          subscribed: 0,
          unsubscribed: 0,
        })
      : summary;
  const everyone = counted ? counted.subscribed + counted.unsubscribed : undefined;
  const sms = filters.source ? (summary.sms.bySource[filters.source] ?? 0) : summary.sms.all;
  const pills: { value: Show; label: string; count?: number }[] = [
    { value: null, label: "All", count: everyone },
    { value: "subscribed", label: "Subscribed", count: counted?.subscribed },
    { value: "unsubscribed", label: "Unsubscribed", count: counted?.unsubscribed },
    { value: "sms", label: "SMS subscribers", count: filters.search ? undefined : sms },
  ];

  return (
    <div className="flex flex-col gap-3 pb-5">
      {/* On a phone the list sits beside the search, and the pills share the next row with the ⋯. */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex min-w-[180px] max-w-md flex-[1_1_180px]">
          <FilterSearch
            value={filters.search}
            onChange={(search) => setFilters({ search, page: 1 })}
            placeholder="Search contacts"
          />
        </div>
        {/* The pills take their room before the search does, and scroll in their track when it's
            tight, so the ⋯ never drops to a row of its own. 3.125rem is the ⋯ and its gap. */}
        <div className="flex min-w-0 max-sm:order-1 max-sm:basis-[calc(100%-3.125rem)] sm:max-w-max sm:flex-[100_1_13rem]">
          <SegmentedPills
            label="Status"
            fill
            options={pills}
            value={filters.filter}
            onChange={(filter) => setFilters({ filter, page: 1 })}
          />
        </div>
        <Select
          value={filters.source ?? ALL_LISTS}
          onValueChange={(v) => setFilters({ source: v === ALL_LISTS ? null : v, page: 1 })}
        >
          {/* A pill like the toolbar's other controls, one width whatever is picked. */}
          <SelectTrigger
            aria-label="List"
            className="h-10 w-32 shrink-0 rounded-full border-glass-border bg-glass-strong text-sm font-medium hover:border-glass-border hover:bg-glass-hover xl:w-44"
          >
            {/* The label as children: Radix fills SelectValue only after hydration. */}
            <SelectValue>{filters.source ? listLabel(filters.source) : "All lists"}</SelectValue>
          </SelectTrigger>
          <SelectContent align="end" className="max-w-[calc(100vw-2rem)]">
            <SelectItem value={ALL_LISTS}>All lists</SelectItem>
            {summary.allLists.map((l) => (
              <SelectItem key={l.source} value={l.source}>
                {listOptionLabel(l)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 max-sm:order-2">
          <MailingListMenu />
        </div>
      </div>

      <FilterChips
        chips={
          filters.filter === "pending"
            ? [{ key: "pending", label: "Pending sync", onRemove: clearPending }]
            : []
        }
        onClearAll={clearPending}
      />
    </div>
  );
}
