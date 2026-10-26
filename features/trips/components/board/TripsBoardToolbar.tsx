"use client";

import { useQueryStates } from "nuqs";
import { ArrowUpDown, Flag, MapPin, User } from "lucide-react";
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
import { pickableRegions, regionNameIn } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { OPEN_STAGES, TRIP_STAGES, type TripStage } from "@/shared/domain/values";
import {
  BOARD_SORTS,
  boardSearchParams,
  type BoardSort,
  type BoardStageView,
} from "../../board.searchParams";
import type { AttentionFlag } from "../../domain/attention";
import { ATTENTION_FLAG_LABELS, STAGE_LABELS } from "../../trip-presentation";
import type { StaffOption } from "./AssignedCell";

const SORT_LABELS: Record<BoardSort, string> = {
  start: "Trip date",
  created: "Newest first",
  updated: "Recently changed",
};

const SCOPES: SegmentedOption<"mine" | "unassigned" | null>[] = [
  { value: null, label: "All" },
  { value: "mine", label: "Mine" },
  { value: "unassigned", label: "Unassigned" },
];

const TIMES: SegmentedOption<"upcoming" | "past" | null>[] = [
  { value: null, label: "All dates" },
  { value: "upcoming", label: "Upcoming" },
  { value: "past", label: "Past" },
];

/** The stage pills, with how many trips the viewer sees in each. */
function stageOptions(counts: Record<TripStage, number>): SegmentedOption<BoardStageView>[] {
  const open = OPEN_STAGES.reduce((sum, s) => sum + counts[s], 0);
  const all = TRIP_STAGES.reduce((sum, s) => sum + counts[s], 0);
  return [
    { value: "open", label: "Open", count: open },
    ...TRIP_STAGES.map((stage) => ({
      value: stage,
      label: STAGE_LABELS[stage],
      count: counts[stage],
    })),
    { value: "all", label: "All", count: all },
  ];
}

/**
 * The board's toolbar: the stage pills on top, then search, whose trips,
 * which dates and the Filters popover (region, what needs attention, a staff
 * member, the order). The month calendar is the Calendar pill's.
 */
export function TripsBoardToolbar({
  counts,
  staff,
  attentionFlags,
  regions,
}: {
  counts: Record<TripStage, number>;
  /** The region list; the filter offers the active ones (and the one in the URL). */
  regions: RegionChoice[];
  /** Admins can filter by staff member; brokers see only their own and the unassigned. */
  staff: StaffOption[];
  /** The flags this viewer may filter by (no owner pay for brokers). */
  attentionFlags: AttentionFlag[];
}) {
  const [filters, setFilters] = useQueryStates(boardSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const update = (patch: { [K in keyof typeof filters]?: (typeof filters)[K] | null }) =>
    setFilters({ ...patch, page: 1 });

  // A flag this viewer may not filter by (an owner-pay one in an old link) is ignored, as the door does.
  const attention =
    filters.attention && attentionFlags.includes(filters.attention) ? filters.attention : null;
  const staffName = (id: string) => staff.find((s) => s.userId === id)?.name ?? "Someone";
  const activeCount =
    (filters.region ? 1 : 0) +
    (attention ? 1 : 0) +
    (filters.staff ? 1 : 0) +
    (filters.sort !== "start" ? 1 : 0);
  const clearAll = () =>
    setFilters({
      search: "",
      scope: null,
      staff: null,
      region: null,
      attention: null,
      time: null,
      sort: null,
      page: 1,
    });

  const chips: FilterChipItem[] = [];
  if (filters.region) {
    chips.push({
      key: "region",
      label: `Region: ${regionNameIn(regions, filters.region)}`,
      onRemove: () => update({ region: null }),
    });
  }
  if (attention) {
    chips.push({
      key: "attention",
      label: `Needs: ${ATTENTION_FLAG_LABELS[attention]}`,
      onRemove: () => update({ attention: null }),
    });
  }
  if (filters.staff) {
    chips.push({
      key: "staff",
      label: `Assigned: ${staffName(filters.staff)}`,
      onRemove: () => update({ staff: null }),
    });
  }
  if (filters.sort !== "start") {
    chips.push({
      key: "sort",
      label: `Order: ${SORT_LABELS[filters.sort]}`,
      onRemove: () => update({ sort: null }),
    });
  }

  return (
    <div className="space-y-3 pb-4">
      <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
        <SegmentedPills
          label="Stage"
          options={stageOptions(counts)}
          value={filters.stage}
          onChange={(stage) => update({ stage })}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <FilterSearch
          value={filters.search}
          onChange={(search) => update({ search })}
          placeholder="Search by guest, boat, email, phone or KOS-…"
        />
        <SegmentedPills
          label="Whose trips"
          options={SCOPES}
          value={filters.scope}
          onChange={(scope) => update({ scope, staff: null })}
        />
        <SegmentedPills
          label="Trip dates"
          options={TIMES}
          value={filters.time}
          onChange={(time) => update({ time })}
        />

        <FilterPopover activeCount={activeCount} onClearAll={clearAll}>
          <FilterField icon={MapPin} label="Region">
            <FilterSelect
              value={filters.region}
              onChange={(region) => update({ region })}
              options={pickableRegions(regions, filters.region).map((r) => r.id)}
              placeholder="Any region"
              allLabel="Any region"
              width="w-full"
              renderLabel={(r) => regionNameIn(regions, r)}
            />
          </FilterField>
          <FilterField icon={Flag} label="Needs attention">
            <FilterSelect
              value={attention}
              onChange={(flag) => update({ attention: flag })}
              options={attentionFlags}
              placeholder="Anything"
              allLabel="Anything"
              width="w-full"
              renderLabel={(f) => ATTENTION_FLAG_LABELS[f]}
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
          <FilterField icon={ArrowUpDown} label="Order">
            <FilterSelect
              value={filters.sort === "start" ? null : filters.sort}
              onChange={(sort) => update({ sort: sort ?? "start" })}
              options={BOARD_SORTS.filter((s) => s !== "start")}
              placeholder={SORT_LABELS.start}
              allLabel={SORT_LABELS.start}
              width="w-full"
              renderLabel={(s) => SORT_LABELS[s]}
            />
          </FilterField>
        </FilterPopover>
      </div>

      <FilterChips chips={chips} onClearAll={clearAll} />
    </div>
  );
}
