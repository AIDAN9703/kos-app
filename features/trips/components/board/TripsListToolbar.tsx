"use client";

import { useQueryStates } from "nuqs";
import { CalendarRange, Hand, KeyRound, MapPin, Radio, Sailboat, User } from "lucide-react";
import { LANE_LABELS, LANES, type Lane } from "@/features/pipeline/domain/lanes";
import { WAITING_ON, WAITING_ON_LABELS } from "@/features/pipeline/domain/next-move";
import { pipelineSearchParams } from "@/features/pipeline/pipeline.searchParams";
import type { PipelineChoices } from "@/features/pipeline/pipeline.types";
import { pickableRegions, regionNameIn } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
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
import { ListTitle } from "@/shared/admin/components/glass";
import { CHANNELS } from "@/shared/domain/values";
import { CHANNEL_LABELS } from "../../trip-presentation";
import type { StaffOption } from "./AssignedCell";

type Scope = "mine" | "unassigned" | null;

/** A broker's list is only ever theirs and the unassigned (PORTALS 5.1), so both together are "All", not "Everyone". */
const SCOPES: Record<"admin" | "broker", SegmentedOption<Scope>[]> = {
  admin: [
    { value: "mine", label: "Mine" },
    { value: "unassigned", label: "Unassigned" },
    { value: null, label: "Everyone" },
  ],
  broker: [
    { value: "mine", label: "Mine" },
    { value: "unassigned", label: "Unassigned" },
    { value: null, label: "All" },
  ],
};

const TIME_LABELS = { upcoming: "Upcoming", past: "Past" } as const;

/**
 * Trips' one toolbar row (PORTALS 9.2): the title and a round gold + (New
 * trip or lead), the search, the lane pills with their counts, whose, and
 * Filters (waiting on, region, channel, boat, owner, assigned, dates). The
 * active filters sit under it as chips. On a phone: the title and search,
 * then the lanes beside Filters (they scroll sideways, fading at the cut
 * edge), then whose across the width.
 */
export function TripsListToolbar({
  portal = "admin",
  counts,
  lane,
  newHref,
  staff,
  regions,
  choices,
}: {
  portal?: "admin" | "broker";
  counts: Record<Lane, number>;
  /** The lane shown ("all" while a search looks across every lane). */
  lane: Lane | "all";
  /** The New trip or lead door. */
  newHref: string;
  /** Admins can filter by staff member; brokers see their own and the unassigned. */
  staff: StaffOption[];
  regions: RegionChoice[];
  /** Owners only for admins. */
  choices: PipelineChoices;
}) {
  const [filters, setFilters] = useQueryStates(pipelineSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const update = (patch: { [K in keyof typeof filters]?: (typeof filters)[K] | null }) =>
    void setFilters({ ...patch, page: 1 });
  const searching = filters.search.trim().length > 0;

  const staffName = (id: string) => staff.find((s) => s.userId === id)?.name ?? "Someone";
  const boatName = (id: string) => choices.boats.find((b) => b.id === id)?.name ?? "A boat";
  const ownerName = (id: string) => choices.owners.find((o) => o.id === id)?.name ?? "An owner";

  const lanes: SegmentedOption<Lane | "all">[] = LANES.map((l) => ({
    value: l,
    label: LANE_LABELS[l],
    count: counts[l],
  }));

  const clearAll = () =>
    void setFilters({
      search: "",
      scope: null,
      waiting: null,
      staff: null,
      region: null,
      channel: null,
      boat: null,
      owner: null,
      time: null,
      page: 1,
    });

  const chips: FilterChipItem[] = [];
  const chip = (key: string, label: string, remove: () => void) =>
    chips.push({ key, label, onRemove: remove });
  if (filters.waiting)
    chip("waiting", `Waiting on: ${WAITING_ON_LABELS[filters.waiting]}`, () =>
      update({ waiting: null })
    );
  if (filters.region)
    chip("region", `Region: ${regionNameIn(regions, filters.region)}`, () =>
      update({ region: null })
    );
  if (filters.channel)
    chip("channel", `Channel: ${CHANNEL_LABELS[filters.channel]}`, () => update({ channel: null }));
  if (filters.boat) chip("boat", `Boat: ${boatName(filters.boat)}`, () => update({ boat: null }));
  if (filters.owner)
    chip("owner", `Owner: ${ownerName(filters.owner)}`, () => update({ owner: null }));
  if (filters.staff)
    chip("staff", `Assigned: ${staffName(filters.staff)}`, () => update({ staff: null }));
  if (filters.time)
    chip("time", `Dates: ${TIME_LABELS[filters.time]}`, () => update({ time: null }));

  return (
    <div className="flex flex-col gap-3 pb-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <ListTitle title="Trips" add={{ label: "New trip or lead", href: newHref }} />

        <div className="flex min-w-[180px] max-w-md flex-[1_1_180px]">
          <FilterSearch
            value={filters.search}
            // Typing a search looks across every lane (9.2); a lane picked after narrows it.
            onChange={(search) =>
              update(filters.search === "" && search !== "" ? { search, lane: null } : { search })
            }
            // Short enough to show whole beside the title on a phone.
            placeholder="Search trips and leads"
          />
        </div>

        {/* On a phone the lanes share a row with Filters (they scroll, fading where they're
            cut) and whose takes the next; from sm they're all items of this row, Filters last. */}
        <div className="flex w-full min-w-0 items-center gap-2.5 sm:contents">
          <div className="flex min-w-0 flex-1 sm:flex-none">
            <SegmentedPills
              label="Lane"
              options={lanes}
              value={lane}
              // Open is the default, except while searching, where no lane means every lane.
              onChange={(next) =>
                update({ lane: next === "open" && !searching ? null : (next as Lane) })
              }
            />
          </div>

          <div className="shrink-0 sm:order-last">
            <FilterPopover activeCount={chips.length} onClearAll={clearAll}>
              <FilterField icon={Hand} label="Waiting on">
                <FilterSelect
                  value={filters.waiting}
                  onChange={(waiting) => update({ waiting })}
                  options={WAITING_ON}
                  placeholder="Anyone"
                  allLabel="Anyone"
                  width="w-full"
                  renderLabel={(w) => WAITING_ON_LABELS[w]}
                />
              </FilterField>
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
              <FilterField icon={Radio} label="Channel">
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
              <FilterField icon={Sailboat} label="Boat">
                <FilterSelect
                  value={filters.boat}
                  onChange={(boat) => update({ boat })}
                  options={choices.boats.map((b) => b.id)}
                  placeholder="Any boat"
                  allLabel="Any boat"
                  width="w-full"
                  renderLabel={boatName}
                />
              </FilterField>
              {choices.owners.length > 0 ? (
                <FilterField icon={KeyRound} label="Owner">
                  <FilterSelect
                    value={filters.owner}
                    onChange={(owner) => update({ owner })}
                    options={choices.owners.map((o) => o.id)}
                    placeholder="Any owner"
                    allLabel="Any owner"
                    width="w-full"
                    renderLabel={ownerName}
                  />
                </FilterField>
              ) : null}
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
              <FilterField icon={CalendarRange} label="Dates">
                <FilterSelect
                  value={filters.time}
                  onChange={(time) => update({ time })}
                  options={["upcoming", "past"] as const}
                  placeholder="Any date"
                  allLabel="Any date"
                  width="w-full"
                  renderLabel={(t) => TIME_LABELS[t]}
                />
              </FilterField>
            </FilterPopover>
          </div>
        </div>

        {/* Whose: a row of its own on a phone, the three sharing it. */}
        <SegmentedPills
          label="Assigned to"
          options={SCOPES[portal]}
          value={filters.scope}
          onChange={(scope) => update({ scope, staff: null })}
          fill
        />
      </div>

      <FilterChips chips={chips} onClearAll={clearAll} />
    </div>
  );
}
