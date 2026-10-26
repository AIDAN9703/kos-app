"use client";

import { useQueryStates } from "nuqs";
import { MessageSquare, User } from "lucide-react";
import {
  FilterChips,
  FilterField,
  FilterPopover,
  FilterSearch,
  FilterSelect,
  SegmentedPills,
  type FilterChipItem,
  type SegmentedOption,
} from "@/shared/admin/filters";
import { AdminListPagination } from "@/shared/admin/components/AdminListPagination";
import { CHANNELS } from "@/shared/domain/values";
import type { StaffOption } from "@/features/trips/components/board/AssignedCell";
import { CHANNEL_LABELS } from "@/features/trips/trip-presentation";
import { inboxSearchParams, type InboxView } from "./inbox-search-params";
import { INQUIRY_STATUS_LABELS } from "./inquiry-presentation";

const VIEWS: SegmentedOption<InboxView>[] = [
  { value: "open", label: "To do" },
  { value: "NEW", label: INQUIRY_STATUS_LABELS.NEW },
  { value: "REPLIED", label: INQUIRY_STATUS_LABELS.REPLIED },
  { value: "CONVERTED", label: INQUIRY_STATUS_LABELS.CONVERTED },
  { value: "CLOSED", label: INQUIRY_STATUS_LABELS.CLOSED },
  { value: "all", label: "All" },
];

const SCOPES: SegmentedOption<"mine" | "unassigned" | null>[] = [
  { value: null, label: "All" },
  { value: "mine", label: "Mine" },
  { value: "unassigned", label: "Unassigned" },
];

/** The inbox toolbar: which ones (to do, by status), search, whose, and the channel and assigned filters. */
export function InquiriesToolbar({ staff }: { staff: StaffOption[] }) {
  const [filters, setFilters] = useQueryStates(inboxSearchParams, { clearOnDefault: true, shallow: false });
  const update = (patch: { [K in keyof typeof filters]?: (typeof filters)[K] | null }) =>
    setFilters({ ...patch, page: 1 });

  const staffName = (id: string) => staff.find((s) => s.userId === id)?.name ?? "Someone";
  const activeCount = (filters.channel ? 1 : 0) + (filters.staff ? 1 : 0);
  const clearAll = () => setFilters({ search: "", scope: null, staff: null, channel: null, page: 1 });

  const chips: FilterChipItem[] = [];
  if (filters.channel) {
    chips.push({
      key: "channel",
      label: `Channel: ${CHANNEL_LABELS[filters.channel]}`,
      onRemove: () => update({ channel: null }),
    });
  }
  if (filters.staff) {
    chips.push({ key: "staff", label: `Assigned: ${staffName(filters.staff)}`, onRemove: () => update({ staff: null }) });
  }

  return (
    <div className="space-y-3 pb-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
          <SegmentedPills label="Show" options={VIEWS} value={filters.view} onChange={(view) => update({ view })} />
        </div>
        <FilterSearch
          value={filters.search}
          onChange={(search) => update({ search })}
          placeholder="Search by name, email, phone, boat or message…"
        />
        <SegmentedPills
          label="Whose inquiries"
          options={SCOPES}
          value={filters.scope}
          onChange={(scope) => update({ scope, staff: null })}
        />
        <FilterPopover activeCount={activeCount} onClearAll={clearAll}>
          <FilterField icon={MessageSquare} label="Channel">
            <FilterSelect
              value={filters.channel}
              onChange={(channel) => update({ channel })}
              options={CHANNELS}
              placeholder="Any channel"
              allLabel="Any channel"
              width="w-full"
              renderLabel={(c) => CHANNEL_LABELS[c]}
            />
          </FilterField>
          {staff.length > 0 ? (
            <FilterField icon={User} label="Assigned">
              <FilterSelect
                value={filters.staff}
                onChange={(id) => update({ staff: id, scope: null })}
                options={staff.map((s) => s.userId)}
                placeholder="Anyone"
                allLabel="Anyone"
                width="w-full"
                renderLabel={staffName}
              />
            </FilterField>
          ) : null}
        </FilterPopover>
      </div>
      <FilterChips chips={chips} onClearAll={clearAll} />
    </div>
  );
}

/** The inbox's pages. */
export function InquiriesPagination({ total, page, limit }: { total: number; page: number; limit: number }) {
  const [, setFilters] = useQueryStates(inboxSearchParams, { shallow: false, clearOnDefault: true });
  return (
    <AdminListPagination
      totalCount={total}
      totalPages={Math.max(1, Math.ceil(total / limit))}
      page={page}
      limit={limit}
      entityLabel="inquiries"
      onPageChange={(next) => setFilters({ page: next })}
      onLimitChange={(next) => setFilters({ limit: next, page: 1 })}
    />
  );
}
